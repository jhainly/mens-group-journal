import { useState } from "react";
import { insightPreview, type Insight } from "@/lib/shapeInsights";
import type { Results } from "@/lib/shape";
import { SaveConflict, type Attempt, type ShapeStore, type Summary } from "@/lib/services/shapeStore";
import styles from "./Shape.module.css";

export type InsightActions = {
  revision: string;
  onSaved: (saved: Summary, updated: Attempt) => void;
};
type Props = InsightActions & {
  attempt: Attempt;
  results: Results;
  store: ShapeStore;
  setBusy: (busy: boolean) => void;
};
type Phase = "idle" | "preview" | "generating" | "failed" | "saving" | "unsaved" | "saved" | "conflict";

export function PersonalInsights({ attempt, results, store, revision, onSaved, setBusy }: Props) {
  const [phase, setPhase] = useState<Phase>(attempt.insights ? "saved" : "idle");
  const [pending, setPending] = useState<Insight>();
  const insights = pending ?? attempt.insights;
  const enabled = process.env.NEXT_PUBLIC_SHAPE_INSIGHTS_ENABLED === "true";
  const refresh = Boolean(attempt.insights || attempt.insightsUnavailable);
  if (!refresh && !enabled && !pending) return null;
  const input = insightPreview(attempt.answers, results);

  async function save(value: Insight) {
    setBusy(true);
    setPending(value);
    setPhase("saving");
    try {
      const saved = await store.saveInsights(attempt.assessmentId, value, revision);
      onSaved(saved, { ...attempt, insights: value, insightsStale: false, insightsUnavailable: false });
      setPending(undefined);
      setPhase("saved");
    } catch (error) {
      setPhase(error instanceof SaveConflict ? "conflict" : "unsaved");
    } finally {
      setBusy(false);
    }
  }

  async function generate() {
    if (!enabled || phase === "generating") return;
    setBusy(true);
    setPhase("generating");
    try {
      const value = await store.generateInsights(attempt.assessmentId, input, revision);
      await save(value);
    } catch {
      setPhase("failed");
      setBusy(false);
    }
  }

  return (
    <section className={`panel stack ${styles.insights}`} aria-labelledby="insights-title">
      <div className="row">
        <h2 id="insights-title">Personal insights</h2>
        <span className="eyebrow">{insights ? "AI summary" : "Optional AI summary"}</span>
      </div>
      {phase === "conflict" ? (
        <p role="alert">This assessment changed elsewhere. Reopen it to see the latest answers and summary. Nothing was overwritten.</p>
      ) : insights && (phase === "saved" || phase === "saving" || phase === "unsaved") ? <>
        {phase === "saved" && attempt.insightsStale && <p role="status"><strong>Previous summary</strong> · Based on your earlier answers.</p>}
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
        {phase === "saved" && enabled && <div>
          <button className="button secondary" onClick={() => setPhase("preview")}>Request new AI summary</button>
        </div>}
        {phase === "unsaved" && <div className="stack">
          <p role="alert">Your summary is only on this screen. Retry saving before you leave. This won’t ask the AI again.</p>
          <button className="button secondary" onClick={() => save(insights)}>Retry save</button>
        </div>}
      </> : phase === "idle" ? <>
        {attempt.insightsUnavailable
          ? <p role="alert">Your saved AI summary couldn’t be opened. Your assessment results are still available.</p>
          : <p>Explore connections between your strengths, interests and working style. Get three ideas for serving and two questions to reflect on.</p>}
        {enabled && <div><button className="button secondary" onClick={() => setPhase("preview")}>
          {refresh ? "Request new AI summary" : "Review what’s shared"}
        </button></div>}
      </> : phase === "generating" ? (
        <p role="status">Creating your summary. Stay on this page while it’s generated and saved.</p>
      ) : <>
        {refresh && <p>Your current summary will be replaced only after the new one is saved. Please allow a minute between requests.</p>}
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
        {phase === "failed" && <p role="alert">We couldn’t create your summary. Try again in a minute or reopen the profile to check for changes. Your saved answers and any previous summary are safe.</p>}
        <div className={styles.actions}>
          <button className="button" onClick={generate}>Generate my summary</button>
          <button className="button secondary" onClick={() => setPhase(attempt.insights ? "saved" : "idle")}>Cancel</button>
        </div>
      </>}
    </section>
  );
}
