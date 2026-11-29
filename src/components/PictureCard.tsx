// A picture with the badge of where it came from, what can be done with it, and a closer look on click.

import { useEffect, useState, type ReactNode } from "react";
import { jobSubject } from "../data/services/generate.ts";
import { sourceBadge, type Candidate } from "../data/repo/images.ts";
import { jobs, useJobs } from "../app/studio.ts";
import type { Job } from "../data/jobs/queue.ts";
import { Picture, SourceBadge } from "./common.tsx";
import { JobRow } from "./Studio.tsx";

function Closer(props: { root: string; path: string; alt: string; onClose: () => void }) {
  const { onClose } = props;
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && onClose();
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [onClose]);
  return (
    <button type="button" className="lightbox" aria-label="Close the picture" onClick={onClose}>
      <Picture root={props.root} path={props.path} alt={props.alt} />
    </button>
  );
}

/** A picture that opens large when clicked. */
export function Zoomable(props: { root: string; path: string; alt: string }) {
  const [open, setOpen] = useState(false);
  return (
    <>
      <button
        type="button"
        className="zoomable"
        title="Look closer"
        aria-label={`Look closer: ${props.alt}`}
        onClick={() => setOpen(true)}
      >
        <Picture root={props.root} path={props.path} alt={props.alt} />
      </button>
      {open && <Closer {...props} onClose={() => setOpen(false)} />}
    </>
  );
}

export type Shape = "portrait" | "board" | "scene";

export function PictureCard(props: {
  root: string;
  picture: Candidate | null;
  alt: string;
  shape?: Shape;
  title?: string;
  /** Stands in for a missing picture. */
  empty?: string;
  selected?: boolean;
  note?: ReactNode;
  children?: ReactNode;
}) {
  const { picture } = props;
  return (
    <figure className={props.selected ? "card-picture card-picture--selected" : "card-picture"}>
      {props.title && <strong className="card-picture__title">{props.title}</strong>}
      <div className={`card-picture__frame card-picture__frame--${props.shape ?? "portrait"}`}>
        {picture ? (
          <Zoomable root={props.root} path={picture.path} alt={props.alt} />
        ) : (
          <span className="muted">{props.empty ?? "No picture yet"}</span>
        )}
      </div>
      <figcaption>
        {picture && (
          <span title={picture.prompt}>
            <SourceBadge text={sourceBadge(picture)} />
          </span>
        )}
        {props.note}
        {props.children && <div className="card-picture__actions">{props.children}</div>}
      </figcaption>
    </figure>
  );
}

/** The jobs still to do for one slot of an asset. */
export function useSlotJobs(ownerId: string, slot: string) {
  const subject = jobSubject(ownerId, slot);
  return useJobs().jobs.filter((j) => j.subject === subject && j.status !== "done");
}

/** Whether a job is still to be done. */
export const isActive = (job: Job) => job.status === "waiting" || job.status === "running";

/**
 * Stands in for pictures that are on their way. A new picture that was cancelled or failed says so and offers another
 * try. With `quiet` there are pictures already, and what ended is left to `EndedNotes`; the same goes for a redo.
 */
export function PendingCards(props: {
  ownerId: string;
  slot: string;
  shape?: Shape;
  quiet?: boolean;
}) {
  const pending = useSlotJobs(props.ownerId, props.slot);
  return pending
    .filter((job) => isActive(job) || (!props.quiet && !job.of))
    .map((job) => (
      <div
        key={job.id}
        className={`card-picture card-picture--pending card-picture__frame--${props.shape ?? "portrait"}`}
      >
        <JobRow job={job} dismiss />
      </div>
    ));
}

/** What became of a try to replace a picture that is still there: no error on it, a note that can be put away. */
export function EndedNotes({ ended }: { ended: Job[] }) {
  return ended
    .filter((job) => !isActive(job))
    .map((job) => (
      <span key={job.id} className="ended-note muted" role="status" title={job.title}>
        {job.status === "cancelled" ? "Cancelled." : "No new picture was drawn."}{" "}
        <button type="button" className="link-button" onClick={() => jobs.retry(job.id)}>
          Retry
        </button>{" "}
        <button type="button" className="link-button" onClick={() => jobs.remove(job.id)}>
          Dismiss
        </button>
      </span>
    ));
}

export function TextButton(props: {
  onClick: () => void;
  children: ReactNode;
  danger?: boolean;
  disabled?: boolean;
  pressed?: boolean;
  title?: string;
}) {
  return (
    <button
      type="button"
      className={props.danger ? "link-button danger-text" : "link-button"}
      disabled={props.disabled}
      aria-pressed={props.pressed}
      title={props.title}
      onClick={props.onClick}
    >
      {props.children}
    </button>
  );
}
