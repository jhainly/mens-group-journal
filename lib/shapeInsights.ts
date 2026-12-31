import { z } from "zod";
import { abilities, causes, gifts, people } from "../data/shape.ts";
import type { Answers, Results } from "./shape.ts";

// The browser preview and the server share the same closed vocabulary.
// Never accept arbitrary Heart entries, survey text or identifiers in a prompt.
function selections(options: string[], max: number) {
  return z.array(z.string().refine(value => options.includes(value)))
    .max(max).refine(items => new Set(items).size === items.length);
}

const skills = Object.values(abilities).flat();
export const insightInput = z.object({
  gifts: z.array(z.object({
    name: z.string().refine(name => gifts.some(([gift]) => gift === name)),
    points: z.number().int().min(1).max(21)
  }).strict()).max(gifts.length)
    .refine(rows => new Set(rows.map(row => row.name)).size === rows.length)
    .refine(rows => rows.every(row => row.points === rows[0].points)),
  people: selections(people, 6),
  causes: selections(causes, 6),
  abilities: selections(skills, skills.length).refine(items => items.length > 0),
  energy: z.enum(["Task-oriented", "People-oriented"]),
  organization: z.enum(["Unstructured", "Balanced", "Structured"])
}).strict();

export type InsightInput = z.infer<typeof insightInput>;

export function insightPreview(answers: Answers, results: Results): InsightInput {
  return insightInput.parse({
    gifts: results.ranked.filter(row => row.points > 0 && row.points === results.ranked[0].points),
    people: people.filter(item => answers.people.includes(item)),
    causes: causes.filter(item => answers.causes.includes(item)),
    abilities: skills.filter(item => answers.abilities.includes(item)),
    energy: results.energyLabel,
    organization: results.organizationLabel
  });
}

// Render plain text only. Fail closed on malformed, truncated or annotated model output.
const text = z.string().trim().min(5).max(350).refine(value => !/[<>]|https?:|www\./i.test(value));
export const insightSchema = z.object({
  summary: z.string().trim().min(30).max(1200).refine(value => !/[<>]|https?:|www\./i.test(value)),
  ideas: z.array(text).length(3),
  questions: z.array(text).length(2)
}).strict();

export type Insight = z.infer<typeof insightSchema>;
