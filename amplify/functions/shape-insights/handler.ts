import { BedrockRuntimeClient, ConverseCommand } from "@aws-sdk/client-bedrock-runtime";
import { DynamoDBClient, UpdateItemCommand } from "@aws-sdk/client-dynamodb";
import { z } from "zod";
import { insightInput, insightSchema } from "../../../lib/shapeInsights.ts";
import { modelId } from "./model.ts";

const model = new BedrockRuntimeClient({ maxAttempts: 1 });
const db = new DynamoDBClient({ maxAttempts: 1 });

const prompt = `You are writing a short reflection for an adult in a Christian men's group.
Use only the supplied SHAPE results. Gift scores are out of 21. Respect ties. Do not describe a zero score as a strength.
Connect a few strengths to stated interests, abilities and working style. Skip missing information.
Use warm, direct second-person language. Offer possibilities, not conclusions about identity or God's will.
Do not infer life history, health conditions, personal experiences or beliefs. Never invent local openings,
organizations, names, resources or scripture. Avoid preaching, rankings of worth, links and markdown.
Return only a JSON object with exactly these fields:
"summary" is one specific paragraph of 60 to 100 words.
"ideas" is an array of exactly three short strings, each suggesting a different realistic way to serve with a concrete first step.
"questions" is an array of exactly two short open-ended questions for private reflection.`;

type Request = {
  identity?: { sub?: string };
  arguments?: { assessmentId?: string; profile?: string };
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

  const profile = insightInput.parse(JSON.parse(args.profile));
  const now = Date.now();
  // One conditional write verifies ownership/completion without reading the journal or answers.
  // Reserve a minute for inference and browser encryption, even if the caller disconnects.
  await storage.send(new UpdateItemCommand({
    TableName: table,
    Key: { userId: { S: owner }, assessmentId: { S: args.assessmentId! } },
    UpdateExpression: "SET insightsRetryAfter = :expires",
    ConditionExpression: "#status = :done AND assessmentVersion = :version AND attribute_not_exists(encryptedInsights) AND (attribute_not_exists(insightsRetryAfter) OR insightsRetryAfter <= :now)",
    ExpressionAttributeNames: { "#status": "status" },
    ExpressionAttributeValues: {
      ":done": { S: "completed" }, ":version": { N: "1" },
      ":now": { N: String(now) }, ":expires": { N: String(now + 60000) }
    }
  }), { abortSignal: AbortSignal.timeout(3000) });

  const response = await bedrock.send(new ConverseCommand({
    modelId,
    system: [{ text: prompt }],
    messages: [{ role: "user", content: [{ text: JSON.stringify(profile) }] }],
    inferenceConfig: { maxTokens: 1600, temperature: 0.4 }
  }), { abortSignal: AbortSignal.timeout(20000) });
  if (response.stopReason !== "end_turn") throw new Error(unavailable);
  const output = response.output?.message?.content?.map(block => block.text ?? "").join("").trim() ?? "";
  const json = output.replace(/^\x60{3}(?:json)?\s*([\s\S]*?)\s*\x60{3}$/i, "$1");
  return { content: JSON.stringify(insightSchema.parse(JSON.parse(json))) };
}

export async function handler(event: Request) {
  try {
    return await generate(event, db, model);
  } catch {
    // Never forward raw validation errors, model output or SDK exceptions to AppSync or logs.
    throw new Error(unavailable);
  }
}
