// The one queue for every picture. One job runs at a time (a second one would not fit in memory), a batch shares its
// preparation, and the engine is made ready before each job. If the engine crashes or hangs, it is restarted once and
// the job is run again. If that fails too, the queue pauses (so that the jobs behind are not all failed as well) and
// the user is asked.

import { EngineError, type ProblemKind, type RunContext } from "../engines/image.ts";
import { newId } from "../util.ts";

export type JobStatus = "waiting" | "running" | "done" | "failed" | "cancelled";

/** Work that several jobs share. `prepare` runs once, before the first of them. */
export interface Batch {
  prepare(context: RunContext): Promise<void>;
}

export interface JobSpec {
  title: string;
  /** What the picture is for, e.g. an actor's id: lets a screen show its own jobs. */
  subject: string;
  /** The picture this job draws again, which stays where it is whatever happens to the job. */
  of?: string;
  batch?: Batch;
  run(context: RunContext): Promise<void>;
}

export interface Job {
  id: string;
  title: string;
  subject: string;
  of: string | null;
  status: JobStatus;
  progress: number | null;
  note: string;
  problem: { kind: ProblemKind; message: string; blockedPid?: number } | null;
  /** How long the last run took. */
  seconds: number | null;
}

export interface QueueState {
  /** Oldest first. */
  jobs: readonly Job[];
  /** Why waiting jobs are not starting. */
  paused: string | null;
  /** The jobs added since the queue last had nothing to do, and how many of them have ended. */
  round: { done: number; total: number };
}

/** What the engine does around the jobs. */
export interface EngineGate {
  /** Starts the engine if it is off, and resolves when it can draw. */
  ready(context: RunContext): Promise<void>;
  /** Restarts it after it crashed or hung. */
  recover(context: RunContext): Promise<void>;
}

interface Entry {
  job: Job;
  spec: JobSpec;
  controller: AbortController | null;
}

export interface QueueOptions {
  engine?: EngineGate;
  /** Called when the last job has ended and nothing waits. */
  onIdle?: () => Promise<void>;
  /** Called after a job has ended, however it ended. */
  onJobEnd?: (job: Job) => void;
  now?: () => number;
}

export class JobQueue {
  #entries: Entry[] = [];
  #paused: string | null = null;
  #working = false;
  #prepared = new WeakSet<Batch>();
  #listeners = new Set<() => void>();
  #idle: Promise<void> = Promise.resolve();
  #state: QueueState = { jobs: [], paused: null, round: { done: 0, total: 0 } };
  #round = new Set<string>();
  #options: QueueOptions;

  constructor(options: QueueOptions = {}) {
    this.#options = options;
  }

  getState = (): QueueState => this.#state;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  add(specs: JobSpec[]): string[] {
    const added = specs.map((spec) => ({
      spec,
      controller: null,
      job: {
        id: newId(),
        title: spec.title,
        subject: spec.subject,
        of: spec.of ?? null,
        status: "waiting" as const,
        progress: null,
        note: "",
        problem: null,
        seconds: null,
      },
    }));
    // Asking again for the same thing puts away what is left of earlier tries.
    const asked = new Set(specs.map((spec) => `${spec.subject} ${spec.of ?? ""}`));
    this.#entries = this.#entries.filter(
      ({ job }) =>
        (job.status !== "failed" && job.status !== "cancelled") ||
        !asked.has(`${job.subject} ${job.of ?? ""}`),
    );
    this.#startRound();
    for (const entry of added) this.#round.add(entry.job.id);
    this.#entries.push(...added);
    // New work is a sign that the user wants to go on.
    this.#paused = null;
    this.#changed();
    this.#start();
    return added.map((e) => e.job.id);
  }

  cancel(id: string): void {
    const entry = this.#find(id);
    if (!entry) return;
    if (entry.job.status === "waiting") {
      this.#update(entry, { status: "cancelled", note: "" });
    } else if (entry.job.status === "running") {
      this.#update(entry, { note: "Cancelling" });
      entry.controller?.abort();
    }
  }

  cancelAll(): void {
    for (const { job } of [...this.#entries].reverse()) this.cancel(job.id);
  }

  /** Puts a failed or cancelled job back in line. */
  retry(id: string): void {
    const entry = this.#find(id);
    if (!entry || (entry.job.status !== "failed" && entry.job.status !== "cancelled")) return;
    this.#startRound();
    this.#round.add(id);
    // It joins the end of the line; its batch has to be prepared again if the engine was restarted.
    this.#entries = [...this.#entries.filter((e) => e !== entry), entry];
    if (entry.spec.batch) this.#prepared.delete(entry.spec.batch);
    this.#paused = null;
    this.#update(entry, {
      status: "waiting",
      progress: null,
      note: "",
      problem: null,
      seconds: null,
    });
    this.#start();
  }

  /** Puts away one job that has ended. */
  remove(id: string): void {
    const entry = this.#find(id);
    if (!entry || entry.job.status === "waiting" || entry.job.status === "running") return;
    this.#entries = this.#entries.filter((e) => e !== entry);
    this.#changed();
  }

  /** Starts waiting jobs again, e.g. once the engine answers. */
  resume(): void {
    if (this.#paused === null) return;
    this.#paused = null;
    this.#changed();
    this.#start();
  }

  /** Removes jobs that have ended. */
  clearFinished(): void {
    this.#entries = this.#entries.filter(
      (e) => e.job.status === "waiting" || e.job.status === "running",
    );
    this.#changed();
  }

  /** Resolves when no job is running or about to run. */
  whenIdle(): Promise<void> {
    return this.#idle;
  }

  /** With nothing to do, what is added next is counted afresh. */
  #startRound(): void {
    const active = this.#entries.some(
      (e) => e.job.status === "waiting" || e.job.status === "running",
    );
    if (!active) this.#round.clear();
  }

  #find(id: string): Entry | undefined {
    return this.#entries.find((e) => e.job.id === id);
  }

  #update(entry: Entry, patch: Partial<Job>): void {
    entry.job = { ...entry.job, ...patch };
    this.#changed();
  }

  #changed(): void {
    const jobs = this.#entries.map((e) => e.job);
    const round = jobs.filter((j) => this.#round.has(j.id));
    const done = round.filter((j) => j.status !== "waiting" && j.status !== "running").length;
    this.#state = { jobs, paused: this.#paused, round: { done, total: round.length } };
    this.#listeners.forEach((l) => l());
  }

  #start(): void {
    if (this.#working) return;
    this.#working = true;
    this.#idle = this.#work();
  }

  async #work(): Promise<void> {
    // Let the caller finish adding before the first job starts.
    await Promise.resolve();
    let ran = false;
    try {
      for (;;) {
        const next = this.#paused === null && this.#entries.find((e) => e.job.status === "waiting");
        if (!next) {
          // Free memory once the work is through (not while it waits for the engine to come back).
          if (ran && this.#paused === null) {
            ran = false;
            await this.#options
              .onIdle?.()
              .catch((e) => console.warn("Could not free the models", e));
            // Something may have been added while the models were being freed.
            continue;
          }
          return;
        }
        ran = true;
        await this.#run(next);
      }
    } finally {
      this.#working = false;
    }
  }

  async #run(entry: Entry): Promise<void> {
    const now = this.#options.now ?? Date.now;
    const controller = new AbortController();
    entry.controller = controller;
    const started = now();
    this.#update(entry, { status: "running", note: "Starting" });
    const context: RunContext = {
      signal: controller.signal,
      progress: (progress, note) => {
        if (entry.job.status === "running" && !controller.signal.aborted)
          this.#update(entry, { progress, note });
      },
    };
    const took = () => Math.round((now() - started) / 100) / 10;
    const attempt = async () => {
      await this.#options.engine?.ready(context);
      const batch = entry.spec.batch;
      if (batch && !this.#prepared.has(batch)) {
        await batch.prepare(context);
        this.#prepared.add(batch);
      }
      await entry.spec.run(context);
    };
    try {
      try {
        await attempt();
      } catch (e) {
        const engine = this.#options.engine;
        const stopped = e instanceof EngineError && e.kind === "unreachable" && !e.needsUser;
        if (!engine || !stopped || controller.signal.aborted) throw e;
        console.warn(entry.job.title, "the engine stopped; restarting it", e, e.detail);
        await engine.recover(context);
        // A fresh engine knows nothing of what the batch prepared.
        if (entry.spec.batch) this.#prepared.delete(entry.spec.batch);
        await attempt();
      }
      this.#update(entry, { status: "done", progress: 1, note: "", seconds: took() });
    } catch (e) {
      const problem =
        e instanceof EngineError
          ? {
              kind: e.kind,
              message: e.message,
              ...(e.blockedPid === undefined ? {} : { blockedPid: e.blockedPid }),
            }
          : { kind: "failed" as const, message: "The picture could not be saved. Press Retry." };
      if (!(e instanceof EngineError) || e.detail)
        console.warn(entry.job.title, e, (e as EngineError).detail);
      if (controller.signal.aborted || problem.kind === "cancelled") {
        this.#update(entry, { status: "cancelled", progress: null, note: "", seconds: took() });
      } else {
        if (problem.kind === "unreachable") this.#paused = problem.message;
        this.#update(entry, {
          status: "failed",
          progress: null,
          note: "",
          problem,
          seconds: took(),
        });
      }
    } finally {
      entry.controller = null;
      this.#options.onJobEnd?.(entry.job);
    }
  }
}
