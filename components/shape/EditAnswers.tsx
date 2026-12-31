import { useEffect, useRef, useState } from "react";
import { pages, progress, ready, type Answers } from "@/lib/shape";
import { SaveConflict } from "@/lib/services/shapeStore";
import { Questions } from "./Questions";
import styles from "./Shape.module.css";

type Props = {
  initial: Answers;
  cancel: () => void;
  save: (answers: Answers) => Promise<void>;
};

export function EditAnswers({ initial, cancel, save }: Props) {
  const [answers, setAnswers] = useState(initial);
  const [page, setPage] = useState(pages.length);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const heading = useRef<HTMLHeadingElement>(null);
  const current = pages[page];
  const changed = JSON.stringify(answers) !== JSON.stringify(initial);
  const complete = ready(answers);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);

  useEffect(() => {
    if (!changed) return;
    function warn(event: BeforeUnloadEvent) {
      event.preventDefault();
      event.returnValue = true;
    }
    function guardNavigation(event: MouseEvent) {
      if (!(event.target instanceof Element) || !event.target.closest("header a, header .nav-button")) return;
      if (event.metaKey || event.ctrlKey || event.shiftKey || event.altKey) return;
      if (busy || !window.confirm("Leave without saving your changes?")) {
        event.preventDefault();
        event.stopPropagation();
      }
    }
    document.addEventListener("click", guardNavigation, true);
    window.addEventListener("beforeunload", warn);
    return () => {
      document.removeEventListener("click", guardNavigation, true);
      window.removeEventListener("beforeunload", warn);
    };
  }, [busy, changed]);

  function discard() {
    if (!changed || window.confirm("Discard your unsaved changes?")) cancel();
  }

  async function submit() {
    if (!complete || !changed || busy) return;
    setBusy(true);
    setError("");
    try {
      await save(answers);
    } catch (error) {
      setError(error instanceof SaveConflict
        ? "This assessment changed elsewhere. Your edits were not saved. Cancel and reopen it to see the latest answers."
        : "We couldn’t save your changes. Check your connection and try again.");
      setBusy(false);
    }
  }

  return <>
    <div className={styles.toolbar}>
      <button className="button secondary" disabled={busy} onClick={discard}>Cancel</button>
      <button className="button" disabled={busy || !complete || !changed} onClick={submit}>
        {busy ? "Saving…" : "Save changes"}
      </button>
      {error && <p role="alert">{error}</p>}
    </div>
    {current && <div>
      <button className={styles.link} disabled={busy} onClick={() => setPage(pages.length)}>← Back to all sections</button>
    </div>}
    <div>
      {current && <span className="eyebrow">{current.section}</span>}
      <h1 ref={heading} tabIndex={-1}>{current?.title ?? "Edit answers"}</h1>
    </div>
    {!current && <p>Choose a section to edit. Saving updates this assessment and recalculates your scores. You can request a new AI summary after saving.</p>}
    {!complete && <p role="alert">Complete all required answers before saving. Check All sections for incomplete answers.</p>}
    <fieldset className={styles.body} disabled={busy}>
      {current ? <>
        <Questions key={page} answers={answers} page={page}
          change={patch => setAnswers(previous => ({ ...previous, ...patch }))} />
        <div className="row">
          <button className="button secondary" onClick={() => setPage(pages.length)}>All sections</button>
          {page < pages.length - 1 && <button className="button secondary" onClick={() => setPage(page + 1)}>Next</button>}
        </div>
      </> : pages.map((item, index) => {
        const { complete, label } = progress(answers, index);
        return <button className={styles.review} key={index} onClick={() => setPage(index)}>
          <span><small>{item.section}{!complete && " · Incomplete"}</small>{item.title}</span>
          <strong>{label} ›</strong>
        </button>;
      })}
    </fieldset>
  </>;
}
