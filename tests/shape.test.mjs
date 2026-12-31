import assert from "node:assert/strict";
import test from "node:test";
import { readFile } from "node:fs/promises";
import { gifts, statements, abilities, people, causes } from "../data/shape.ts";
import { blankAnswers, updatedAssessment, highlightedGifts, pages, progress, ready, score } from "../lib/shape.ts";
import { encryptJournalAnswer, decryptJournalAnswer } from "../lib/encryption.ts";

function complete() {
  const a = blankAnswers();
  a.gifts.fill(0);
  a.energy.fill(1);
  a.organization.fill(1);
  a.people.push("Children");
  a.causes.push("Education");
  a.abilities.push("Tutoring");
  return a;
}

test("v1 matches the workbook inventory", () => {
  assert.equal(statements.length, 119);
  assert.equal(new Set(statements).size, 119);
  assert.equal(gifts.length, 17);
  assert.equal(people.length, 19);
  assert.equal(causes.length, 26);
  assert.equal(Object.keys(abilities).length, 14);
  assert.equal(new Set(Object.values(abilities).flat()).size, 120);
  assert.equal(pages.length, 13);
});

test("page 2 worked example and each of the 17 answer-key rows", () => {
  const a = complete();
  [1, 18, 35, 52, 69, 86, 103].forEach((n, i) => { a.gifts[n - 1] = [3, 2, 3, 1, 2, 3, 1][i]; });
  assert.deepEqual(score(a).ranked[0], { name: "Administration", points: 15 });
  const names = "Administration Apostleship Discernment Encouragement Evangelism Faith Giving Helps Hospitality Intercession Knowledge Leadership Mercy Prophecy Shepherding Teaching Wisdom".split(" ");
  names.forEach((name, i) => {
    a.gifts.fill(0);
    for (const start of [0, 17, 34, 51, 68, 85, 102]) a.gifts[start + i] = 3;
    assert.deepEqual(highlightedGifts(score(a)), [{ name, points: 21 }]);
  });
});

test("sixth-place ties are included and all-zero scores have no standout", () => {
  const a = complete();
  assert.equal(highlightedGifts(score(a)).length, 0);
  a.gifts.fill(3, 0, 5);
  a.gifts.fill(2, 5, 8);
  a.gifts.fill(1, 8, 17);
  assert.equal(highlightedGifts(score(a)).length, 8);
  a.gifts[5] = 3;
  assert.equal(highlightedGifts(score(a)).length, 6);
});

test("personality cutoffs, including a six-question midpoint", () => {
  const a = complete();
  for (let total = 6; total <= 24; total++) {
    a.organization = a.organization.map((_, i) => 1 + Math.max(0, Math.min(3, total - 6 - i * 3)));
    assert.equal(score(a).organizationTotal, total);
    assert.equal(score(a).organizationLabel, total <= 14 ? "Unstructured" : total === 15 ? "Balanced" : "Structured");
  }
  for (let total = 7; total <= 28; total++) {
    a.energy = a.energy.map((_, i) => 1 + Math.max(0, Math.min(3, total - 7 - i * 3)));
    assert.equal(score(a).energyLabel, total <= 17 ? "Task-oriented" : "People-oriented");
  }
});

test("zero counts as answered, reflections are optional, incomplete or invalid answers cannot score", () => {
  const a = complete();
  assert.ok(ready(a));
  assert.ok(!ready(blankAnswers()));
  a.gifts[17] = null;
  assert.ok(progress(a, 0).complete);
  assert.equal(progress(a, 1).label, "16 of 17");
  assert.throws(() => score(a));
  for (const patch of [{ people: [] }, { causes: Array(7).fill("Education") }, { abilities: [] },
    { gifts: Array(119).fill(4) }, { energy: Array(7).fill(0) }, { organization: Array(6).fill(null) }]) {
    assert.throws(() => score({ ...complete(), ...patch }));
  }
});

test("editing replaces answers in place and recalculates scores without copying a summary", () => {
  const original = { assessmentId: crypto.randomUUID(), completedAt: "2026-12-01T00:00:00.000Z",
    answers: complete(), page: pages.length, insights: { summary: "Old summary" } };
  const edits = structuredClone(original.answers);
  edits.gifts[0] = 3;
  edits.organization.fill(4);
  edits.experiences[0] = "Private edit";
  const updated = updatedAssessment(original, edits);
  assert.equal(updated.assessmentId, original.assessmentId);
  assert.equal(updated.completedAt, original.completedAt);
  assert.ok(updated.editedAt);
  assert.deepEqual(updated.results.ranked[0], { name: "Administration", points: 3 });
  assert.equal(updated.results.organizationLabel, "Structured");
  assert.equal(updated.answers.experiences[0], "Private edit");
  assert.equal(original.answers.gifts[0], 0);
  assert.ok(!("insights" in updated));
  assert.throws(() => updatedAssessment(original, { ...edits, people: [] }));
  assert.throws(() => updatedAssessment({ ...original, completedAt: undefined }, edits));
});

test("private answers and scores round-trip in a single encrypted payload", async () => {
  const answers = complete();
  answers.experiences[0] = "A private reflection";
  const attempt = { answers, results: score(answers) };
  const payload = await encryptJournalAnswer(JSON.stringify(attempt), "test secret");
  assert.ok(!JSON.stringify(payload).includes(answers.experiences[0]));
  assert.deepEqual(JSON.parse(await decryptJournalAnswer(payload, "test secret")), attempt);
  await assert.rejects(decryptJournalAnswer(payload, "different secret"));
});

// Run the AppSync functions with identity conversion so the requests can be
// checked without a live table or access to any member data.
async function shapeResolver(file) {
  const source = await readFile(new URL("../amplify/data/" + file, import.meta.url), "utf8");
  const stub = `const util = {
    dynamodb: { toMapValues: value => value },
    time: { nowISO8601: () => "2026-01-01T00:00:00.000Z" },
    unauthorized: () => { throw Error("Unauthorized") },
    error: message => { throw Error(message) }
  };`;
  const code = source.replace('import { util } from "@aws-appsync/utils";', stub);
  return import("data:text/javascript;base64," + Buffer.from(code).toString("base64"));
}

test("SHAPE checks for any existing draft or completed assessment, including legacy IDs", async () => {
  const check = await shapeResolver("check-shape.js");
  assert.throws(() => check.request({}), /Unauthorized/);
  const lookup = check.request({ identity: { sub: "owner" }, args: { userId: "other" } });
  assert.equal(lookup.operation, "Query");
  assert.equal(lookup.consistentRead, true);
  assert.equal(lookup.query.expression, "userId = :owner");
  assert.deepEqual(lookup.query.expressionValues, { ":owner": "owner" });
  assert.equal(lookup.limit, 1);
  assert.equal(lookup.projection.expression, "assessmentId");
  assert.throws(() => check.response({ error: { type: "unavailable" } }), /Unable to check/);
  assert.throws(() => check.response({ result: { items: [{ assessmentId: crypto.randomUUID() }] } }), /already started/);
  assert.equal(check.response({ result: { items: [] } }), true);
});

test("concurrent SHAPE starts require the same absent key and cannot select a different owner or ID", async () => {
  const start = await shapeResolver("start-shape.js");
  const owner = crypto.randomUUID();
  const request = () => start.request({
    identity: { sub: owner }, prev: { result: true },
    args: { userId: "other", assessmentId: crypto.randomUUID(), revision: crypto.randomUUID(),
      encryptedPayload: "encrypted", status: "completed" }
  });
  assert.throws(() => start.request({ prev: { result: true } }), /Unauthorized/);
  assert.throws(() => start.request({ identity: { sub: owner }, prev: { result: false } }), /Unauthorized/);
  const first = request();
  assert.equal(first.operation, "PutItem");
  assert.deepEqual(first.key, { userId: owner, assessmentId: owner });
  assert.deepEqual(request().key, first.key);
  assert.equal(first.attributeValues.status, "draft");
  assert.equal(first.attributeValues.encryptedPayload, "encrypted");
  assert.equal(first.condition.expression, "attribute_not_exists(userId)");
  assert.throws(() => start.response({ error: { type: "ConditionalCheckFailedException" } }), /Unable to start/);
  assert.equal(start.response({}), true);
});
