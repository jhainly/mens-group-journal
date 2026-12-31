import { useEffect, useRef, useState } from "react";
import { pages, progress, ready, score, type Answers } from "@/lib/shape";
import { SaveConflict, type ShapeStore, type Attempt, type Summary } from "@/lib/services/shapeStore";
import { Questions } from "./Questions";
import styles from "./Shape.module.css";

type Props = {
  store: ShapeStore;
  initial: Attempt;
  revision?: string;
  close: (saved: Summary, result?: Attempt) => void;
};

type Status = "saved" | "saving" | "error" | "conflict";

export function Survey({ store, initial, revision, close }: Props) {
  const [attempt, setAttempt] = useState(initial);
  const [status, setStatus] = useState<Status>("saved");
  const [busy, setBusy] = useState(false);
  const [showMissing, setShowMissing] = useState(false);
  const { page, answers } = attempt;
  const current = pages[page];
  const lastPage = page === pages.length - 1;
  const summary = useRef<Summary>();
  const lastRevision = useRef(revision);
  const pending = useRef<Attempt>();
  const saving = useRef<Promise<boolean>>();
  const timer = useRef<ReturnType<typeof setTimeout>>();
  const heading = useRef<HTMLHeadingElement>(null);

  // Only one write per attempt can be in flight. Replace queued edits with the latest snapshot.
  function flush(): Promise<boolean> {
    clearTimeout(timer.current);
    if (saving.current) return saving.current;
    if (!pending.current) return Promise.resolve(true);
    setStatus("saving");
    saving.current = (async () => {
      try {
        while (pending.current) {
          const snapshot = pending.current;
          const saved = await store.save(snapshot, lastRevision.current);
          summary.current = saved;
          lastRevision.current = saved.revision;
          if (pending.current === snapshot) pending.current = undefined;
        }
        setStatus("saved");
        return true;
      } catch (error) {
        setStatus(error instanceof SaveConflict ? "conflict" : "error");
        return false;
      } finally {
        saving.current = undefined;
      }
    })();
    return saving.current;
  }

  function queue(next: Attempt) {
    setAttempt(next);
    pending.current = next;
    clearTimeout(timer.current);
    setStatus("saving");
    timer.current = setTimeout(flush, 450);
  }

  const flushRef = useRef(flush);
  useEffect(() => {
    const savePending = flushRef.current;
    function warn(event: BeforeUnloadEvent) {
      if (pending.current) {
        event.preventDefault();
        event.returnValue = true;
      }
    }
    function onHide() {
      if (document.hidden) void savePending();
    }
    async function guardNav(event: MouseEvent) {
      if (!pending.current || !(event.target instanceof Element) || !event.target.closest("header a, header .nav-button")) return;
      const target = event.target.closest<HTMLElement>("header a, header .nav-button");
      event.preventDefault();
      event.stopPropagation();
      if (await savePending() && !pending.current && target?.isConnected) target.click();
    }
    window.addEventListener("beforeunload", warn);
    document.addEventListener("visibilitychange", onHide);
    document.addEventListener("click", guardNav, true);
    return () => {
      window.removeEventListener("beforeunload", warn);
      document.removeEventListener("visibilitychange", onHide);
      document.removeEventListener("click", guardNav, true);
      void savePending();
    };
  }, []);

  useEffect(() => {
    heading.current?.focus({ preventScroll: true });
    window.scrollTo(0, 0);
  }, [page]);

  function go(target: number) {
    setShowMissing(false);
    queue({ ...attempt, page: target });
    void flush();
  }

  function next() {
    if (!progress(answers, page).complete) {
      setShowMissing(true);
      heading.current?.focus();
      return;
    }
    if (!lastPage) {
      go(page + 1);
    } else if (!ready(answers)) {
      go(pages.length);
      setShowMissing(true);
    } else {
      void finish(true);
    }
  }

  async function finish(submit: boolean) {
    setBusy(true);
    const result = submit ? { ...attempt, results: score(answers), completedAt: new Date().toISOString() } : undefined;
    if (result) pending.current = result;
    else if (!pending.current && !summary.current) pending.current = attempt;
    if (await flush() && summary.current) {
      close(summary.current, result);
    } else {
      // A failed submission must be explicitly retried, never completed by a later draft autosave.
      if (result) pending.current = attempt;
      setBusy(false);
    }
  }

  function change(patch: Partial<Answers>) {
    queue({ ...attempt, answers: { ...answers, ...patch } });
  }

  const blocked = busy || status === "conflict";
  const completed = pages.filter((item, i) => item.field !== "experiences" && progress(answers, i).complete).length;
  return <>
    <div className={styles.toolbar}>
      <span role="status">{status === "saved" ? (lastRevision.current ? "Saved" : "New assessment")
        : status === "saving" ? "Saving…" : "Not saved"}</span>
      <button className="button secondary" disabled={blocked} onClick={() => finish(false)}>Save &amp; exit</button>
      {status === "error" && <div role="alert">
        Save failed. Check your connection and retry before leaving. If you were submitting, submit again after saving.{" "}
        <button className={styles.link} onClick={flush}>Retry save</button>
      </div>}
      {status === "conflict" && <div role="alert">
        This assessment changed on another device. Your latest edits here were not saved.{" "}
        <button className={styles.link} onClick={() => {
          if (window.confirm("Discard local edits and reload the latest saved assessment?")) {
            pending.current = undefined;
            window.location.reload();
          }
        }}>Reload saved version</button>
      </div>}
    </div>
    <div>
      <div className="row">
        {current ? <>
          <button type="button" className={styles.link} disabled={blocked} onClick={() => go(pages.length)}>
            <span aria-hidden="true">← </span>Back to all sections
          </button>
          <strong>{progress(answers, page).label}</strong>
        </> : <strong>{completed} of {pages.length - 1} required pages complete</strong>}
      </div>
      <progress aria-label="Required pages completed" value={completed} max={pages.length - 1} />
    </div>
    <div>
      {current && <span className="eyebrow">{current.section} · {page + 1} / {pages.length}</span>}
      <h1 ref={heading} tabIndex={-1}>{current?.title ?? "All sections"}</h1>
    </div>
    <fieldset className={styles.body} disabled={blocked}>
      {current ? <>
        {showMissing && !progress(answers, page).complete && <div role="alert">Answer every statement or make at least one selection to continue.</div>}
        <Questions key={page} answers={answers} page={page} change={change} />
        <div className="row">
          <button className="button secondary" disabled={!page} onClick={() => go(page - 1)}>Previous</button>
          <button className="button" onClick={next}>
            {lastPage ? (busy ? "Saving…" : "Submit") : "Next"}
          </button>
        </div>
      </> : <>
        {showMissing && <p role="alert">Your assessment hasn’t been submitted. Complete the missing answers below, then submit from Experiences.</p>}
        <p>Choose a section to continue or change your answers. Submit from the last section, Experiences.</p>
        {pages.map((item, i) => {
          const { complete, label } = progress(answers, i);
          return (
            <button className={styles.review} key={i} onClick={() => go(i)}>
              <span><small>{item.section}{!complete && " · Incomplete"}</small>{item.title}</span>
              <strong>{label} ›</strong>
            </button>
          );
        })}
      </>}
    </fieldset>
  </>;
}
