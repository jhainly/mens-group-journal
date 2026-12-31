"use client";

import { getCurrentUser } from "aws-amplify/auth";
import { generateClient } from "aws-amplify/data";
import type { GraphQLQuery } from "aws-amplify/api";
import type { Schema } from "@/amplify/data/resource";
import { configureAmplify } from "@/lib/amplifyClient";
import { decryptJournalAnswer, encryptJournalAnswer } from "@/lib/encryption";
import { initializeJournalEncryptionSecretFromSub, getJournalEncryptionSecret } from "@/lib/journalKey";
import { getJournalKeyEnvelope } from "@/lib/services/dataClient";
import { insightInput, insightSchema, type Insight, type InsightInput } from "@/lib/shapeInsights";
import { answersSchema, pages, score, version, type Answers, type Results } from "@/lib/shape";

export type Summary = {
  assessmentId: string;
  status: string;
  revision: string;
  updatedAt: string;
  completedAt?: string | null;
};

export type Attempt = {
  assessmentId: string;
  answers: Answers;
  page: number;
  results?: Results;
  insights?: Insight;
  insightsUnavailable?: boolean;
  completedAt?: string;
};

export type ShapeStore = Awaited<ReturnType<typeof openShapeStore>>;

// The generated model update helper doesn't expose AppSync's conditional write.
// Match the previous revision so a stale tab cannot overwrite newer work or reopen a result.
const update = `mutation SaveShape($input: UpdateShapeAssessmentInput!, $condition: ModelShapeAssessmentConditionInput!) {
  updateShapeAssessment(input: $input, condition: $condition) {
    assessmentId status revision updatedAt completedAt
  }
}`;

export class SaveConflict extends Error {}

export async function openShapeStore() {
  await configureAmplify();
  const { userId } = await getCurrentUser();
  const client = generateClient<Schema>();
  const model = client.models.ShapeAssessment;
  const profile = await client.models.UserProfile.get({ userId });
  const envelope = getJournalKeyEnvelope(profile.data);
  if (profile.errors?.length || envelope?.version !== 2) throw new Error("Sign in again to unlock your journal.");
  await initializeJournalEncryptionSecretFromSub({ sub: userId, envelope });
  const secret = getJournalEncryptionSecret();
  if (!secret) throw new Error("Unable to unlock journal.");

  async function checkSession() {
    if ((await getCurrentUser()).userId !== userId || secret !== getJournalEncryptionSecret()) {
      throw new Error("Session changed.");
    }
  }

  async function list() {
    await checkSession();
    const history: Summary[] = [];
    let nextToken: string | null | undefined;
    do {
      const response = await model.list({
        userId, nextToken,
        selectionSet: ["assessmentId", "revision", "status", "updatedAt", "completedAt"]
      });
      if (response.errors?.length) throw new Error("Unable to load history.");
      history.push(...response.data);
      nextToken = response.nextToken;
    } while (nextToken);
    return history.sort((a, b) => (b.completedAt ?? b.updatedAt).localeCompare(a.completedAt ?? a.updatedAt));
  }

  async function decryptInsights(assessmentId: string, ciphertext: string): Promise<Insight> {
    const json = await decryptJournalAnswer(JSON.parse(ciphertext), secret!);
    const value = JSON.parse(json);
    if (value.assessmentId !== assessmentId || value.version !== 1) throw new Error("Invalid summary.");
    return insightSchema.parse(value.insights);
  }

  async function generateInsights(assessmentId: string, input: InsightInput): Promise<Insight> {
    await checkSession();
    const response = await client.mutations.generateShapeInsights({
      assessmentId, profile: JSON.stringify(insightInput.parse(input))
    }, { authMode: "userPool" });
    if (!response.data?.content || response.errors?.length) throw new Error("Summary unavailable.");
    return insightSchema.parse(JSON.parse(response.data.content));
  }

  async function saveInsights(assessmentId: string, insights: Insight): Promise<Insight> {
    await checkSession();
    const payload = { version: 1, assessmentId, insights: insightSchema.parse(insights) };
    const encryptedInsights = JSON.stringify(await encryptJournalAnswer(JSON.stringify(payload), secret!));
    try {
      const saved = await client.graphql<GraphQLQuery<{ updateShapeAssessment: Summary }>>({
        query: update,
        variables: {
          input: { userId, assessmentId, encryptedInsights },
          condition: { status: { eq: "completed" }, encryptedInsights: { attributeExists: false } }
        },
        authMode: "userPool"
      });
      if (saved.data?.updateShapeAssessment && !saved.errors?.length) return insights;
    } catch {
      // The first save may have succeeded even if the caller lost its response.
    }
    const result = await model.get({ userId, assessmentId }, { selectionSet: ["encryptedInsights"] });
    if (!result.data?.encryptedInsights || result.errors?.length) throw new Error("Summary was not saved.");
    return decryptInsights(assessmentId, result.data.encryptedInsights);
  }

  async function read(assessmentId: string) {
    await checkSession();
    const { data, errors } = await model.get({ userId, assessmentId });
    if (!data || errors?.length || data.assessmentVersion !== version) throw new Error("Unable to load assessment.");
    const json = await decryptJournalAnswer(JSON.parse(data.encryptedPayload), secret!);
    const payload = JSON.parse(json);
    const answers = answersSchema.parse(payload.answers);
    if (assessmentId !== payload.assessmentId || !Number.isInteger(payload.page) ||
        payload.page < 0 || payload.page > pages.length || data.status !== (payload.completedAt ? "completed" : "draft")) {
      throw new Error("Invalid assessment.");
    }
    const attempt: Attempt = { assessmentId, page: payload.page, answers };
    if (payload.completedAt) {
      const results = score(answers);
      if (JSON.stringify(results) !== JSON.stringify(payload.results)) throw new Error("Invalid assessment results.");
      attempt.completedAt = payload.completedAt;
      attempt.results = results;
      if (data.encryptedInsights) {
        try {
          attempt.insights = await decryptInsights(assessmentId, data.encryptedInsights);
        } catch {
          // The scored assessment remains usable even if the optional summary cannot be read.
          attempt.insightsUnavailable = true;
        }
      }
    }
    return { attempt, revision: data.revision };
  }

  async function save(attempt: Attempt, previous: string | undefined): Promise<Summary> {
    await checkSession();
    const { assessmentId, completedAt } = attempt;
    const encrypted = await encryptJournalAnswer(JSON.stringify(attempt), secret!);
    const revision = crypto.randomUUID();
    const input = {
      userId, assessmentId, revision, assessmentVersion: version, completedAt,
      encryptedPayload: JSON.stringify(encrypted), status: completedAt ? "completed" : "draft"
    };
    try {
      if (!previous) {
        const result = await model.create(input);
        if (result.data && !result.errors?.length) return result.data;
      } else {
        const result = await client.graphql<GraphQLQuery<{ updateShapeAssessment: Summary }>>({
          query: update,
          variables: { input, condition: { revision: { eq: previous }, status: { eq: "draft" } } },
          authMode: "userPool"
        });
        if (result.data?.updateShapeAssessment && !result.errors?.length) return result.data.updateShapeAssessment;
      }
    } catch {
      // A response may have been lost after a successful write. Check before reporting failure.
    }
    const { data, errors } = await model.get({ userId, assessmentId });
    if (data && !errors?.length) {
      if (data.revision === revision) return data;
      if (data.revision !== previous) throw new SaveConflict();
    }
    throw new Error("Unable to confirm save.");
  }

  return { list, read, save, generateInsights, saveInsights };
}
