import { useState } from "react";
import { EditAnswers } from "./EditAnswers";
import { experiences, gifts } from "@/data/shape";
import { highlightedGifts } from "@/lib/shape";
import { PersonalInsights, type InsightActions } from "./PersonalInsights";
import type { Attempt, ShapeStore } from "@/lib/services/shapeStore";
import styles from "./Shape.module.css";

type Props = InsightActions & { attempt: Attempt; store: ShapeStore; back: () => void };

export function Profile({ attempt, store, back, revision, onSaved }: Props) {
  const [editing, setEditing] = useState(false);
  const [busy, setBusy] = useState(false);
  const { answers, results, completedAt } = attempt;
  if (!results || !completedAt) return null;
  if (editing) return <EditAnswers initial={answers} cancel={() => {
    setEditing(false);
    window.scrollTo(0, 0);
  }} save={async updated => {
    const change = await store.edit(attempt, updated, revision);
    onSaved(change.saved, change.attempt);
    setEditing(false);
    window.scrollTo(0, 0);
  }} />;
  const top = highlightedGifts(results);
  const notes = experiences.flatMap(([name], index) => {
    const text = answers.experiences[index].trim();
    return text ? [<div key={name}><h3>{name}</h3><p className={styles.note}>{text}</p></div>] : [];
  });

  function chart(items: typeof top) {
    return items.map(({ name, points }) => (
      <div key={name} className={styles.score}>
        <div className="row"><strong>{name}</strong><span>{points} / 21</span></div>
        <meter aria-label={name} min={0} max={21} value={points} />
        <p>{gifts.find(([gift]) => gift === name)?.[1]}</p>
      </div>
    ));
  }

  return <>
    <div className="row">
      <span className="eyebrow">Completed {new Date(completedAt).toLocaleString()}</span>
      <div className={styles.actions}>
        <button className="button secondary" disabled={busy} onClick={() => setEditing(true)}>Edit answers</button>
        <button className="button secondary" disabled={busy} onClick={back}>Back to My SHAPE</button>
      </div>
    </div>
    <h1>My SHAPE profile</h1>
    {attempt.editedAt && <small>Answers updated {new Date(attempt.editedAt).toLocaleString()}</small>}
    <PersonalInsights attempt={attempt} results={results} store={store}
      revision={revision} onSaved={onSaved} setBusy={setBusy} />
    <section className="panel stack">
      <h2>Spiritual gifts</h2>
      <p>Each gift draws on seven answers worth up to three points each. Use these results to explore ways to serve and ask people who know you what they see in you.</p>
      {top.length > 6 && <p>More than six gifts are shown because of a tie.</p>}
      {!top.length && <p>All gifts scored zero. No particular gift stood out in these answers.</p>}
      {chart(top)}
      {top.length < results.ranked.length && <details>
        <summary>See all 17 scores</summary>
        {chart(results.ranked)}
      </details>}
    </section>
    <section className="panel stack">
      <h2>Heart</h2>
      <div><h3>People I want to serve</h3><p>{answers.people.join(", ")}</p></div>
      <div><h3>Issues and causes</h3><p>{answers.causes.join(", ")}</p></div>
    </section>
    <section className="panel stack">
      <h2>Abilities</h2>
      <p>{answers.abilities.join(", ")}</p>
    </section>
    <section className="panel stack">
      <h2>Personality</h2>
      <div className="grid two">
        <div>
          <h3>{results.energyLabel} · {results.energyTotal} / 28</h3>
          <p>{results.energyTotal <= 17 ? "You gain energy from completing tasks and advancing a goal."
            : "You gain energy from building relationships and bringing people together."}</p>
        </div>
        <div>
          <h3>{results.organizationLabel} · {results.organizationTotal} / 24</h3>
          <p>{results.organizationTotal === 15 ? "You balance spontaneity with planning."
            : results.organizationTotal < 15 ? "You enjoy flexibility and working things out as you go."
            : "You prefer clear plans and predictable routines."}</p>
        </div>
      </div>
    </section>
    <section className="panel stack">
      <h2>Experiences</h2>
      {notes.length ? <details><summary>Show private reflections</summary>{notes}</details> : <p>No reflections added.</p>}
    </section>
    <button className="button secondary" disabled={busy} onClick={back}>Back to My SHAPE</button>
  </>;
}
