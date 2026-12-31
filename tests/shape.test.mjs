import assert from "node:assert/strict";
import test from "node:test";
import { gifts, statements, abilities, people, causes } from "../data/shape.ts";
import { blankAnswers, newAssessmentVersion, highlightedGifts, pages, progress, ready, score } from "../lib/shape.ts";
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

test("editing creates an independent version with recalculated scores and no stale summary", () => {
  const original = { ...newAssessmentVersion(complete()), insights: { summary: "Old summary" } };
  const edits = structuredClone(original.answers);
  edits.gifts[0] = 3;
  edits.organization.fill(4);
  edits.experiences[0] = "Private edit";
  const updated = newAssessmentVersion(edits);
  assert.notEqual(updated.assessmentId, original.assessmentId);
  assert.deepEqual(updated.results.ranked[0], { name: "Administration", points: 3 });
  assert.equal(updated.results.organizationLabel, "Structured");
  assert.equal(updated.answers.experiences[0], "Private edit");
  assert.equal(original.answers.gifts[0], 0);
  assert.equal(original.results.organizationLabel, "Unstructured");
  assert.ok(!("insights" in updated));
  assert.throws(() => newAssessmentVersion({ ...edits, people: [] }));
});

test("a fresh summary uses a separate assessment even when the answers are unchanged", () => {
  const original = newAssessmentVersion(complete());
  const copy = newAssessmentVersion(original.answers);
  assert.notEqual(copy.assessmentId, original.assessmentId);
  assert.deepEqual(copy.results, original.results);
  assert.notEqual(copy.answers.gifts, original.answers.gifts);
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
