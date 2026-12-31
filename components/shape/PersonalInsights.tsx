import { useState } from "react";
import { insightPreview, type Insight } from "@/lib/shapeInsights";
import type { Results } from "@/lib/shape";
import type { Attempt, ShapeStore } from "@/lib/services/shapeStore";
import styles from "./Shape.module.css";

type Props = { attempt: Attempt; results: Results; store: ShapeStore };
type Phase = "idle" | "preview" | "generating" | "failed" | "saving" | "unsaved" | "saved";

export function PersonalInsights({ attempt, results, store }: Props) {
  const [phase, setPhase] = useState<Phase>(attempt.insights ? "saved" : "idle");
  const [insights, setInsights] = useState<Insight | undefined>(attempt.insights);
  if (attempt.insightsUnavailable) {
    return <p role="alert">Your saved AI summary couldn’t be opened. Your assessment results are still available.</p>;
  }
  if (!insights && process.env.NEXT_PUBLIC_SHAPE_INSIGHTS_ENABLED !== "true") return null;
  const input = insightPreview(attempt.answers, results);

  async function save(value: Insight) {
    setPhase("saving");
    try {
      setInsights(await store.saveInsights(attempt.assessmentId, value));
      setPhase("saved");
    } catch {
      setPhase("unsaved");
    }
  }

  async function generate() {
    setPhase("generating");
    try {
      const value = await store.generateInsights(attempt.assessmentId, input);
      setInsights(value);
      await save(value);
    } catch {
      setPhase("failed");
    }
  }

  return (
    <section className={`panel stack ${styles.insights}`} aria-labelledby="insights-title">
      <div className="row">
        <h2 id="insights-title">Personal insights</h2>
        <span className="eyebrow">{insights ? "AI summary" : "Optional AI summary"}</span>
      </div>
      {insights ? <>
        <p>{insights.summary}</p>
        <div>
          <h3>Ways to serve</h3>
          <ul>{insights.ideas.map((idea, i) => <li key={i}>{idea}</li>)}</ul>
        </div>
        <div>
          <h3>Questions for reflection</h3>
          <ol>{insights.questions.map((question, i) => <li key={i}>{question}</li>)}</ol>
        </div>
        <small>AI can make mistakes. Treat these as ideas to explore with someone who knows you.</small>
        {phase === "saving" && <p role="status">Encrypting and saving your summary…</p>}
        {phase === "saved" && <small role="status">Saved privately with this assessment.</small>}
        {phase === "unsaved" && <div className="stack">
          <p role="alert">Your summary is only on this screen. Retry saving before you leave. This won’t ask the AI again.</p>
          <button className="button secondary" onClick={() => save(insights)}>Retry save</button>
        </div>}
      </> : phase === "idle" ? <>
        <p>Explore connections between your strengths, interests and working style. Get three ideas for serving and two questions to reflect on.</p>
        <div><button className="button secondary" onClick={() => setPhase("preview")}>Review what’s shared</button></div>
      </> : phase === "generating" ? (
        <p role="status">Creating your summary. Stay on this page while it’s generated and saved.</p>
      ) : <>
        <p>Choose “Generate my summary” to send the following results to Amazon Bedrock in the US for processing by GPT-OSS-20B. Your browser will encrypt and save the summary with this assessment.</p>
        <dl>
          <dt>All {input.gifts.length} spiritual gift scores (out of 21)</dt>
          <dd>
            <ul className={styles.sharedGifts}>
              {input.gifts.map(({ name, points }) => (
                <li key={name}><span>{name}</span> <strong>{points}</strong></li>
              ))}
            </ul>
          </dd>
          <dt>People</dt><dd>{input.people.join(", ") || "None"}</dd>
          <dt>Causes</dt><dd>{input.causes.join(", ") || "None"}</dd>
          <dt>Abilities</dt><dd>{input.abilities.join(", ")}</dd>
          <dt>Personality</dt><dd>{input.energy} · {input.organization}</dd>
        </dl>
        <p>The model won’t receive your name, email, account ID, individual answers, custom Heart entries, experiences or journal reflections.</p>
        {phase === "failed" && <p role="alert">We couldn’t create your summary. Reopen the profile to check for a saved copy, or try again in a minute. Your assessment is unchanged.</p>}
        <div className={styles.actions}>
          <button className="button" onClick={generate}>Generate my summary</button>
          <button className="button secondary" onClick={() => setPhase("idle")}>Cancel</button>
        </div>
      </>}
    </section>
  );
}
