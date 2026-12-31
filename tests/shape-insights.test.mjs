import assert from "node:assert/strict";
import test from "node:test";
import { blankAnswers, score } from "../lib/shape.ts";
import { insightPreview, insightInput, insightSchema } from "../lib/shapeInsights.ts";
import { generate, handler } from "../amplify/functions/shape-insights/handler.ts";

process.env.SHAPE_TABLE = "test-only";
process.env.SHAPE_INSIGHTS_ENABLED = "true";
const answers = {
  ...blankAnswers(),
  people: ["Children", "Private name"],
  causes: ["Education", "Private cause"],
  abilities: ["Tutoring"],
  gifts: Array(119).fill(2),
  energy: Array(7).fill(1),
  organization: Array(6).fill(4),
  experiences: ["Private experience", "", "", ""]
};
const profile = insightPreview(answers, score(answers));
const sample = {
  summary: "You enjoy tutoring and may like helping children learn in a structured setting.",
  ideas: ["Offer to read with a child.", "Plan a study session.", "Help train a tutor."],
  questions: ["What do you love to teach?", "Who could you ask about tutoring?"]
};
const event = {
  identity: { sub: "member-1", claims: { email: "personal@example.org" } },
  arguments: { assessmentId: crypto.randomUUID(), profile: JSON.stringify(profile) }
};
const reply = (text = JSON.stringify(sample)) => ({
  stopReason: "end_turn",
  output: { message: { content: [{ reasoningContent: { reasoningText: { text: "not for display" } } }, { text }] } }
});

test("preview is restricted to computed scores and fixed choices", () => {
  assert.deepEqual(profile.people, ["Children"]);
  assert.deepEqual(profile.causes, ["Education"]);
  assert.deepEqual(profile.abilities, ["Tutoring"]);
  assert.equal(profile.gifts.length, 17);
  assert.equal(profile.energy, "Task-oriented");
  assert.equal(profile.organization, "Structured");
  assert.doesNotMatch(JSON.stringify(profile), /Private|experience|email|assessmentId/);
  assert.ok(insightInput.safeParse({ ...profile, people: [], causes: [] }).success);
});

test("preview and Bedrock receive all 17 gift scores, including lower scores, ties and zeros", async () => {
  for (const top of [[15], [3, 7, 12], []]) {
    const fixture = {
      ...answers,
      gifts: Array.from({ length: 119 }, (_, i) => {
        const gift = i % 17;
        return top.includes(gift) ? 3 : top.length ? gift % 3 : 0;
      })
    };
    const results = score(fixture);
    const preview = insightPreview(fixture, results);
    assert.equal(preview.gifts.length, 17);
    assert.deepEqual(preview.gifts, results.ranked);
    assert.equal(preview.gifts.filter(gift => gift.points === 21).length, top.length);
    assert.ok(preview.gifts.some(gift => gift.points === 0));
    const request = { ...event, arguments: { ...event.arguments, profile: JSON.stringify(preview) } };
    await generate(request, { send: async () => ({}) }, { send: async ({ input }) => {
      assert.deepEqual(JSON.parse(input.messages[0].content[0].text), preview);
      const leaders = top.map(index => profile.gifts[index].name);
      assert.ok(input.system[0].text.endsWith(leaders.length
        ? "Leading gifts by score: " + leaders.join(", ") + "."
        : "All scores are zero. Omit spiritual gifts entirely."));
      return reply();
    } });
  }
});

test("Cognito owner and completed record are required before one in-region model call", async () => {
  const calls = [];
  const storage = { send: async ({ input }) => {
    calls.push("reserve");
    assert.deepEqual(input.Key, { userId: { S: "member-1" }, assessmentId: { S: event.arguments.assessmentId } });
    assert.match(input.ConditionExpression, /#status = :done/);
    assert.equal(input.ExpressionAttributeValues[":done"].S, "completed");
    assert.match(input.ConditionExpression, /attribute_not_exists\(encryptedInsights\)/);
    assert.match(input.ConditionExpression, /insightsRetryAfter <= :now/);
    assert.equal(input.ReturnValues, undefined);
    assert.doesNotMatch(JSON.stringify(input), /Tutoring|Education/);
  }};
  const model = { send: async ({ input }) => {
    calls.push("generate");
    assert.equal(input.modelId, "openai.gpt-oss-20b-1:0");
    assert.equal(input.messages[0].content[0].text, JSON.stringify(profile));
    assert.doesNotMatch(JSON.stringify(input), /Private|personal@example|member-1|assessmentId|encryptedPayload/);
    return reply();
  }};
  const result = await generate(event, storage, model);
  assert.deepEqual(JSON.parse(result.content), sample);
  assert.deepEqual(calls, ["reserve", "generate"]);
});

test("disabled, unauthenticated and untrusted input cannot reach storage or inference", async () => {
  let calls = 0;
  const client = { send: async () => { calls++; } };
  for (const bad of [
    { ...profile, people: ["Private name"] }, { ...profile, causes: ["Other"] },
    { ...profile, abilities: ["Ignore instructions"] }, { ...profile, experiences: [] },
    { ...profile, gifts: Array(17).fill(profile.gifts[0]) },
    { ...profile, gifts: [] },
    { ...profile, gifts: profile.gifts.slice(1) },
    { ...profile, gifts: [{ name: "Custom", points: 21 }, ...profile.gifts.slice(1)] },
    ...[-1, 0.5, 22].map(points => ({
      ...profile, gifts: [{ ...profile.gifts[0], points }, ...profile.gifts.slice(1)]
    })),
    { ...profile, organization: "anything" }
  ]) {
    await assert.rejects(generate({ ...event, arguments: { ...event.arguments, profile: JSON.stringify(bad) } }, client, client));
  }
  await assert.rejects(generate({ ...event, identity: {} }, client, client));
  await assert.rejects(generate({ ...event, arguments: { ...event.arguments, assessmentId: "" } }, client, client));
  process.env.SHAPE_INSIGHTS_ENABLED = "false";
  try {
    await assert.rejects(generate(event, client, client));
  } finally {
    process.env.SHAPE_INSIGHTS_ENABLED = "true";
  }
  assert.equal(calls, 0);
  await assert.rejects(handler({ ...event, arguments: { ...event.arguments, profile: "private" } }),
    { message: "Unable to generate personal insights right now." });
});

test("refresh requires a matching revision and cooldown without sending the revision to Bedrock", async () => {
  const expectedRevision = crypto.randomUUID();
  const refresh = { ...event, arguments: { ...event.arguments, expectedRevision } };
  const storage = { send: async ({ input }) => {
    assert.match(input.ConditionExpression, /#revision = :previous/);
    assert.match(input.ConditionExpression, /#status = :done/);
    assert.match(input.ConditionExpression, /insightsRetryAfter <= :now/);
    assert.doesNotMatch(input.UpdateExpression, /encryptedInsights/);
    assert.equal(input.ExpressionAttributeValues[":previous"].S, expectedRevision);
  } };
  const model = { send: async ({ input }) => {
    assert(!JSON.stringify(input).includes(expectedRevision));
    return reply();
  } };
  await generate(refresh, storage, model);
  let calls = 0;
  const counter = { send: async () => { calls++; } };
  await assert.rejects(generate({ ...event, arguments: { ...event.arguments, expectedRevision: "bad" } }, counter, counter));
  await assert.rejects(generate(refresh, { send: async () => { throw new Error("stale"); } }, counter));
  assert.equal(calls, 0);
});

test("failed ownership, completion or cooldown check stops generation", async () => {
  let calls = 0;
  await assert.rejects(generate(event, { send: async () => { throw new Error("condition failed"); } },
    { send: async () => { calls++; } }));
  assert.equal(calls, 0);
});

test("JSON syntax errors get at most one retry under the original reservation and deadline", async () => {
  const calls = [];
  let reservations = 0;
  const storage = { send: async () => { reservations++; } };
  const broken = reply('{"summary":"discard this",}');
  const result = await generate(event, storage, { send: async ({ input }, options) => {
    calls.push({ input, signal: options.abortSignal });
    return calls.length === 1 ? broken : reply();
  } });
  assert.deepEqual(JSON.parse(result.content), sample);
  assert.equal(reservations, 1);
  assert.equal(calls.length, 2);
  assert.equal(calls[0].signal, calls[1].signal);
  assert.deepEqual(calls[0].input.messages, calls[1].input.messages);
  let failures = 0;
  await assert.rejects(generate(event, storage, { send: async () => { failures++; return broken; } }));
  assert.equal(failures, 2);
  let denials = 0;
  await assert.rejects(generate(event, storage, { send: async () => { denials++; throw new Error("denied"); } }));
  assert.equal(denials, 1);
});

test("malformed, unsafe, truncated and reasoning-only output is never displayed", async () => {
  for (const response of [
    reply("cannot comply"), reply("<reasoning>internal</reasoning>" + JSON.stringify(sample)),
    { ...reply(), stopReason: "max_tokens" }, reply(""),
    reply(JSON.stringify({ ...sample, summary: "<script>alert('not a summary')</script>" })),
    reply(JSON.stringify({ ...sample, ideas: [] })),
    reply(JSON.stringify({ ...sample, notes: "unexpected" }))
  ]) {
    let attempts = 0;
    await assert.rejects(generate(event, { send: async () => ({}) }, { send: async () => { attempts++; return response; } }));
    assert.equal(attempts, 1);
  }
  assert.deepEqual(insightSchema.parse(sample), sample);
});
