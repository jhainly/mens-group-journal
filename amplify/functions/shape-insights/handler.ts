import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { z } from "zod";
import { insightInput, insightSchema } from "../../../lib/shapeInsights.ts";
import { modelId } from "./model.ts";

const model = new BedrockRuntimeClient({ maxAttempts: 1 });
const db = new DynamoDBClient({ maxAttempts: 1 });

const prompt = `You are writing a short reflection for an adult in a Christian men's group.
Use only the supplied SHAPE results. Consider the full profile of 17 spiritual gifts, each scored from 0 to 21.
Use the whole score pattern for context. Mention only the leading gifts by name and respect ties. Never label low or zero scores as strengths or flaws.
If all scores are zero, skip spiritual gifts and use interests, abilities and working style instead.
Connect a few strengths to stated interests, abilities and working style. Skip missing information.
Use warm, direct second-person language. Use tentative language. Never claim to know the person's identity, calling or God's will.
Do not infer life history, health conditions, personal experiences or beliefs. Never invent local openings,
organizations, names, resources or scripture. Avoid preaching, rankings of worth, links and markdown. Never suggest sharing personal details or images publicly.
Return one valid JSON object. Use double quotes and escape embedded quotes. Include exactly these fields:
"summary" is one specific paragraph of 60 to 100 words.
"ideas" is an array of exactly three short strings, each suggesting a different realistic way to serve with a concrete first step.
"questions" is an array of exactly two short open-ended questions for private reflection.`;

type Request = {
  identity?: { sub?: string };
  arguments?: { assessmentId?: string; profile?: string; expectedRevision?: string | null };
};

const unavailable = "Unable to generate personal insights right now.";

export async function generate(event: Request, storage: Pick<DynamoDBClient, "send">, bedrock: Pick<BedrockRuntimeClient, "send">) {
  const table = process.env.SHAPE_TABLE;
  const owner = event.identity?.sub;
  const args = event.arguments;
  if (process.env.SHAPE_INSIGHTS_ENABLED !== "true" || !table || !owner ||
      !z.string().uuid().safeParse(args?.assessmentId).success || !args?.profile || args.profile.length > 8192) {
    throw new Error(unavailable);
  }

  const previous = args.expectedRevision;
  if (previous != null && !z.string().uuid().safeParse(previous).success) throw new Error(unavailable);
  // Older clients can make a first request only. Refreshing requires the current revision.
  const guard = previous ? "#revision = :previous" : "attribute_not_exists(encryptedInsights)";
  const profile = insightInput.parse(JSON.parse(args.profile));
  const highest = Math.max(...profile.gifts.map(gift => gift.points));
  const guidance = highest === 0
    ? "All scores are zero. Omit spiritual gifts entirely."
    : "Leading gifts by score: " + profile.gifts.filter(gift => gift.points === highest).map(gift => gift.name).join(", ") + ".";
  const now = Date.now();
  // One conditional write verifies ownership/completion without reading the journal or answers.
  // Reserve a minute for inference and browser encryption, even if the caller disconnects.
  await storage.send(new UpdateItemCommand({
    TableName: table,
    Key: { userId: { S: owner }, assessmentId: { S: args.assessmentId! } },
    UpdateExpression: "SET insightsRetryAfter = :expires",
    ConditionExpression: `#status = :done AND assessmentVersion = :version AND ${guard} AND (attribute_not_exists(insightsRetryAfter) OR insightsRetryAfter <= :now)`,
    ExpressionAttributeNames: { "#status": "status", ...(previous && { "#revision": "revision" }) },
    ExpressionAttributeValues: {
      ...(previous && { ":previous": { S: previous } }),
      ":done": { S: "completed" }, ":version": { N: "1" },
      ":now": { N: String(now) }, ":expires": { N: String(now + 60000) }
    }
  }), { abortSignal: AbortSignal.timeout(3000) });

  // Both attempts share one reservation and one time budget. Never send the bad output back.
  const deadline = Date.now() + 20000;
  const abortSignal = AbortSignal.timeout(20000);
  for (let attempt = 0; attempt < 2; attempt++) {
    const response = await bedrock.send(new ConverseCommand({
      modelId,
      system: [{ text: prompt + "\n" + guidance }],
      messages: [{ role: "user", content: [{ text: JSON.stringify(profile) }] }],
      inferenceConfig: { maxTokens: 1600, temperature: attempt === 0 ? 0.4 : 0.1 }
    }), { abortSignal });
    if (response.stopReason !== "end_turn") throw new Error(unavailable);
    const output = response.output?.message?.content?.map(block => block.text ?? "").join("").trim() ?? "";
    const json = output.replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, "$1");
    let value: unknown;
    try {
      value = JSON.parse(json);
    } catch {
      if (attempt === 0 && json.startsWith("{") && deadline - Date.now() >= 5000) continue;
      throw new Error(unavailable);
    }
    return { content: JSON.stringify(insightSchema.parse(value)) };
  }
  throw new Error(unavailable);
}

export async function handler(event: Request) {
  try {
    return await generate(event, db, model);
  } catch {
    // Never forward raw validation errors, model output or SDK exceptions to AppSync or logs.
    throw new Error(unavailable);
  }
}
