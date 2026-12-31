import { z } from "zod";
import { abilities, energy, experiences, gifts, organization, statements } from "../data/shape.ts";

export const version = 1;
export const pageSize = 17;
const giftPages = Array.from({ length: statements.length / pageSize }, (_, i) => ({
  section: "Spiritual gifts",
  title: `Questions ${i * pageSize + 1}–${(i + 1) * pageSize}`,
  field: "gifts" as const
}));

export const pages = [
  ...giftPages,
  { section: "Heart", title: "Who would you most like to serve?", field: "people" },
  { section: "Heart", title: "Which issues move you to act?", field: "causes" },
  { section: "Abilities", title: "What do you do well and enjoy?", field: "abilities" },
  { section: "Personality", title: "How are you energized?", field: "energy" },
  { section: "Personality", title: "How are you organized?", field: "organization" },
  { section: "Experiences", title: "What has shaped you?", field: "experiences" }
] as const;

const heart = z.array(z.string().trim().min(1).max(80)).max(6);
const scale = z.number().int().min(1).max(4).nullable();
const skills = Object.values(abilities).flat();
export const answersSchema = z.object({
  gifts: z.array(z.number().int().min(0).max(3).nullable()).length(statements.length),
  people: heart,
  causes: heart,
  abilities: z.array(z.string().refine(value => skills.includes(value))).max(skills.length),
  energy: z.array(scale).length(energy.length),
  organization: z.array(scale).length(organization.length),
  experiences: z.array(z.string().max(4000)).length(experiences.length)
});

export type Answers = z.infer<typeof answersSchema>;

export function blankAnswers(): Answers {
  return {
    gifts: statements.map(() => null), people: [], causes: [], abilities: [],
    energy: energy.map(() => null), organization: organization.map(() => null),
    experiences: experiences.map(() => "")
  };
}

export function progress(answers: Answers, page: number) {
  const { field } = pages[page];
  if (field === "experiences") return { complete: true, label: "Optional" };
  if (field === "people" || field === "causes" || field === "abilities") {
    const count = answers[field].length;
    return { complete: count > 0, label: `${count} selected` };
  }
  const ratings = field === "gifts"
    ? answers.gifts.slice(page * pageSize, (page + 1) * pageSize)
    : answers[field];
  const count = ratings.filter(value => value !== null).length;
  return { complete: count === ratings.length, label: `${count} of ${ratings.length}` };
}

export function ready(answers: Answers) {
  return pages.every((_, i) => progress(answers, i).complete);
}

export function score(input: Answers) {
  const answers = answersSchema.parse(input);
  if (!ready(answers)) throw new Error("Complete all required sections before scoring.");

  // Page 13. Gift A takes statements 1, 18, 35, 52, 69, 86 and 103, and so on.
  const ranked = gifts.map(([name], index) => {
    let points = 0;
    for (let i = index; i < answers.gifts.length; i += gifts.length) {
      points += answers.gifts[i]!;
    }
    return { name, points };
  }).sort((a, b) => b.points - a.points);

  const energyTotal = answers.energy.reduce<number>((sum, value) => sum + value!, 0);
  const organizationTotal = answers.organization.reduce<number>((sum, value) => sum + value!, 0);
  // The six printed organization prompts have a midpoint of 15, unlike the seven energy prompts.
  return {
    ranked,
    energyTotal,
    energyLabel: energyTotal <= 17 ? "Task-oriented" : "People-oriented",
    organizationTotal,
    organizationLabel: organizationTotal < 15 ? "Unstructured" : organizationTotal === 15 ? "Balanced" : "Structured"
  };
}

export type Results = ReturnType<typeof score>;

// Never copy a previous AI summary into the encrypted answers.
export function updatedAssessment(original: { assessmentId: string; completedAt?: string; page: number }, input: Answers) {
  if (!original.completedAt) throw new Error("Only completed assessments can be edited.");
  const answers = answersSchema.parse(input);
  return {
    assessmentId: original.assessmentId,
    completedAt: original.completedAt,
    editedAt: new Date().toISOString(),
    page: original.page,
    answers,
    results: score(answers)
  };
}

export function highlightedGifts(results: Results) {
  // Include every tie at sixth place. A zero alone is not evidence of a strength.
  return results.ranked.filter(gift => gift.points > 0 && gift.points >= results.ranked[5].points);
}
