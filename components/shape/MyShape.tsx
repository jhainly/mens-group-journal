"use client";

import { useEffect, useState } from "react";
import { blankAnswers, newAssessmentVersion, type Answers } from "@/lib/shape";
import { openShapeStore, type ShapeStore, type Summary, type Attempt } from "@/lib/services/shapeStore";
import { Profile } from "./Profile";
import { Survey } from "./Survey";
import styles from "./Shape.module.css";

type Selection = { attempt: Attempt; revision?: string };

export function MyShape() {
  const [store, setStore] = useState<ShapeStore>();
  const [history, setHistory] = useState<Summary[]>([]);
  const [selected, setSelected] = useState<Selection>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const session = await openShapeStore();
        const items = await session.list();
        if (active) {
          setHistory(items);
          setStore(session);
        }
      } catch {
        if (active) setError("We couldn’t open your private assessments. Check your connection or sign in again.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function open(item: Summary) {
    if (!store) return;
    setError("");
    setLoading(true);
    try {
      setSelected(await store.read(item.assessmentId));
      window.scrollTo(0, 0);
    } catch {
      setError("We couldn’t open this assessment. Your saved work has not been changed. Try signing in again.");
    } finally {
      setLoading(false);
    }
  }

  function close(saved?: Summary, result?: Attempt) {
    if (saved) setHistory(items => [saved, ...items.filter(item => item.assessmentId !== saved.assessmentId)]);
    setSelected(result ? { attempt: result } : undefined);
    window.scrollTo(0, 0);
  }

  async function createVersion(answers: Answers) {
    if (!store) throw new Error("Assessment unavailable.");
    const version = newAssessmentVersion(answers);
    const saved = await store.save(version, undefined);
    close(saved, version);
    return version;
  }

  const drafts = history.filter(item => item.status === "draft");
  const completed = history.filter(item => item.status === "completed");
  const attempt = selected?.attempt;
  return <div className={styles.root}>
    {loading ? <p role="status">Opening My SHAPE…</p>
      : attempt?.results && store ? <Profile store={store} attempt={attempt} back={() => close()}
          createVersion={createVersion}
          onSaved={(id, insights) => setSelected(previous => previous?.attempt.assessmentId === id
            ? { ...previous, attempt: { ...previous.attempt, insights, insightsUnavailable: false } }
            : previous)} />
      : attempt && store ? <Survey store={store} initial={attempt} revision={selected.revision} close={close} />
      : <>
        <section className={styles.hero}>
          <span className="eyebrow">Personal assessment</span>
          <h1>My SHAPE</h1>
          <p>Discover how your gifts, interests and experiences can guide the way you serve.</p>
          <div className={styles.actions}>
            {store && !drafts.length && <button className="button" onClick={() => {
              setError("");
              setSelected({ attempt: { answers: blankAnswers(), assessmentId: crypto.randomUUID(), page: 0 } });
            }}>{completed.length ? "Retake assessment" : "Start assessment"}</button>}
            {drafts.map(item => <button key={item.assessmentId} className="button" onClick={() => open(item)}>
              Continue assessment{drafts.length > 1 ? " · " + new Date(item.updatedAt).toLocaleString() : ""}
            </button>)}
            {completed.length > 0 && <button className="button secondary" onClick={() => open(completed[0])}>View latest results</button>}
          </div>
          {drafts.length === 1 && <small>Draft saved {new Date(drafts[0].updatedAt).toLocaleString()}</small>}
        </section>
        {error && <div role="alert">{error} <button className={styles.link} onClick={() => window.location.reload()}>Reload</button></div>}
        {completed.length > 0 && <section className="stack">
          <h2>Assessment history</h2>
          {completed.map(item => <button className={styles.review} key={item.assessmentId} onClick={() => open(item)}>
            {new Date(item.completedAt ?? item.updatedAt).toLocaleString()}<strong>View profile ›</strong>
          </button>)}
        </section>}
        <section className="panel stack">
          <h2>Five parts of your profile</h2>
          {[
            ["Spiritual gifts", "Rate 119 statements in seven short sets."],
            ["Heart", "Choose the people and causes closest to you."],
            ["Abilities", "Identify skills you enjoy using."],
            ["Personality", "Explore how you gain energy and organize your work."],
            ["Experiences", "Reflect on your story, if you choose."]
          ].map(([name, detail]) => <div key={name} className={styles.part}>
            <span>{name[0]}</span><div><strong>{name}</strong><p>{detail}</p></div>
          </div>)}
        </section>
        <p>Your answers and results are encrypted in your browser and saved to your account. You can pause and return on another device. Your group and its leaders won’t see your answers or scores. This assessment doesn’t affect the leaderboard.</p>
        <small>Adapted from the Mountain Springs Church S.H.A.P.E. assessment, based on material by Rick Warren.</small>
      </>}
  </div>;
}
