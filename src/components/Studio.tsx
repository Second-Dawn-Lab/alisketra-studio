// The parts of drawing that show on many screens: the engine's status, the queue and a job's row.

import { Button, ProgressBar } from "@seconddawn/ui";
import { useState } from "react";
import { useApp } from "../app/context.ts";
import { jobs, useEngine, useJobs } from "../app/studio.ts";
import { ENGINE_MESSAGES } from "../data/engines/comfy/supervisor.ts";
import type { Job } from "../data/jobs/queue.ts";

/** "● Ready": shown in the top bar and next to every Draw button. */
export function EngineChip() {
  const { state, label, problem } = useEngine();
  return (
    <span
      className="engine-chip"
      role="status"
      title={problem ?? (state === "warming" ? ENGINE_MESSAGES.warming : undefined)}
    >
      <span className={`dot dot--${state}`} aria-hidden="true" />
      <span className="sr-only">Engine: </span>
      {label}
    </span>
  );
}

export function StatusDot() {
  const { navigate } = useApp();
  return (
    <button
      type="button"
      className="status-dot"
      title="The engine that draws. Open Settings."
      onClick={() => navigate({ screen: "settings" })}
    >
      <EngineChip />
    </button>
  );
}

export function JobRow({ job, dismiss }: { job: Job; dismiss?: boolean }) {
  const waiting = job.status === "waiting";
  const running = job.status === "running";
  return (
    <div className={`job job--${job.status}`}>
      <div className="job__head">
        <strong>{job.title}</strong>
        {(waiting || running) && (
          <button type="button" className="small-button" onClick={() => jobs.cancel(job.id)}>
            Cancel
          </button>
        )}
        {(job.status === "failed" || job.status === "cancelled") && (
          <button type="button" className="small-button" onClick={() => jobs.retry(job.id)}>
            Retry
          </button>
        )}
        {dismiss && (job.status === "failed" || job.status === "cancelled") && (
          <button type="button" className="small-button" onClick={() => jobs.remove(job.id)}>
            Dismiss
          </button>
        )}
      </div>
      {running && (
        <ProgressBar
          label={job.title}
          value={Math.round((job.progress ?? 0) * 100)}
          max={job.progress === null ? undefined : 100}
        />
      )}
      <span className={job.status === "failed" ? "danger-text" : "muted"}>
        {waiting && "Waiting"}
        {running && (job.note || "Working")}
        {job.status === "done" &&
          `Done${job.seconds === null ? "" : ` in ${Math.round(job.seconds)} s`}`}
        {job.status === "cancelled" && "Cancelled"}
        {job.status === "failed" && job.problem?.message}
      </span>
    </div>
  );
}

export function QueueButton() {
  const { jobs: list, paused } = useJobs();
  const [open, setOpen] = useState(false);
  if (list.length === 0) return null;
  const left = list.filter((j) => j.status === "waiting" || j.status === "running").length;
  const failed = list.filter((j) => j.status === "failed").length;
  const label = failed ? `${failed} failed` : left ? `Drawing: ${left}` : "Queue done";
  return (
    <div className="queue">
      <Button
        aria-expanded={open}
        className={failed ? "queue__button--failed" : ""}
        onClick={() => setOpen(!open)}
      >
        {label}
      </Button>
      {open && (
        <div className="queue__panel" role="dialog" aria-label="Queue">
          <div className="row row--between">
            <h2>Queue</h2>
            <button
              type="button"
              className="icon-button"
              aria-label="Close"
              onClick={() => setOpen(false)}
            >
              ×
            </button>
          </div>
          {paused && (
            <p className="notice" role="status">
              {paused} The waiting pictures go on when you press Retry or draw something new.
            </p>
          )}
          <div className="queue__list">
            {[...list].reverse().map((job) => (
              <JobRow key={job.id} job={job} />
            ))}
          </div>
          <div className="row">
            {left > 0 && <Button onClick={() => jobs.cancelAll()}>Cancel all</Button>}
            <Button onClick={() => jobs.clearFinished()} disabled={left === list.length}>
              Clear finished
            </Button>
          </div>
        </div>
      )}
    </div>
  );
}
