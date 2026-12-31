"use client";

import { useEffect, useState } from "react";
import { openShapeStore, type ShapeStore, type Summary, type Attempt } from "@/lib/services/shapeStore";
import { Profile } from "./Profile";
import { Survey } from "./Survey";
import styles from "./Shape.module.css";

type Selection = { attempt: Attempt; revision: string };

export function MyShape() {
  const [store, setStore] = useState<ShapeStore>();
  const [assessment, setAssessment] = useState<Summary>();
  const [selected, setSelected] = useState<Selection>();
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState("");

  useEffect(() => {
    let active = true;
    async function load() {
      try {
        const session = await openShapeStore();
        const item = await session.current();
        if (active) {
          setAssessment(item);
          setStore(session);
        }
      } catch {
        if (active) setError("We couldn’t open your private assessment. Check your connection or sign in again.");
      } finally {
        if (active) setLoading(false);
      }
    }
    void load();
    return () => { active = false; };
  }, []);

  async function open() {
    if (!store) return;
    setError("");
    setLoading(true);
    try {
      const selection = assessment ? await store.read(assessment.assessmentId) : await store.start();
      setSelected(selection);
      if (selection.attempt.completedAt) {
        const { assessmentId, completedAt } = selection.attempt;
        setAssessment({ assessmentId, completedAt, updatedAt: completedAt, status: "completed", revision: selection.revision });
      }
      window.scrollTo(0, 0);
    } catch {
      setError("We couldn’t open this assessment. Your saved work has not been changed. Try signing in again.");
    } finally {
      setLoading(false);
    }
  }

  function close(saved?: Summary, result?: Attempt) {
    if (saved) setAssessment(saved);
    setSelected(result && saved ? { attempt: result, revision: saved.revision } : undefined);
    window.scrollTo(0, 0);
  }

  function updateProfile(saved: Summary, attempt: Attempt) {
    setAssessment(saved);
    setSelected({ attempt, revision: saved.revision });
  }

  const completed = assessment?.status === "completed";
  const attempt = selected?.attempt;
  return <div className={styles.root}>
    {loading ? <p role="status">Opening My SHAPE…</p>
      : selected && attempt?.results && store ? <Profile store={store} attempt={attempt}
          revision={selected.revision} back={() => close()} onSaved={updateProfile} />
      : selected && attempt && store ? <Survey store={store} initial={attempt} revision={selected.revision} close={close} />
      : <>
        <section className={styles.hero}>
          <span className="eyebrow">Personal assessment</span>
          <h1>My SHAPE</h1>
          <p>Discover how your gifts, interests and experiences can guide the way you serve.</p>
          <div className={styles.actions}>
            {store && <button className="button" onClick={open}>
              {completed ? "View results" : assessment ? "Continue assessment" : "Start assessment"}
            </button>}
          </div>
          {assessment && <small>{completed
            ? "You can edit your answers and request a new AI summary from your results."
            : "Draft saved " + new Date(assessment.updatedAt).toLocaleString()}</small>}
        </section>
        {error && <div role="alert">{error} <button className={styles.link} onClick={() => window.location.reload()}>Reload</button></div>}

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
