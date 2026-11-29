// Drawing: the one job queue, the engine for the current settings, and the supervisor that starts and stops it.

import { useSyncExternalStore } from "react";
import { createComfyEngine } from "../data/engines/comfy/engine.ts";
import { EngineSupervisor, type EngineState } from "../data/engines/comfy/supervisor.ts";
import type { ImageEngine } from "../data/engines/image.ts";
import { JobQueue } from "../data/jobs/queue.ts";
import { DEFAULT_SETTINGS, type AppSettings } from "../data/settings.ts";
import { comfyTransport, serverPort } from "../platform/comfy.ts";

export const engineFor = (settings: AppSettings): ImageEngine =>
  createComfyEngine(comfyTransport(settings.comfy.address, settings.comfy.folder), {
    models: settings.comfy,
  });

/** The settings the supervisor works with; kept up to date by StudioProvider. */
let current: AppSettings = DEFAULT_SETTINGS;

export const supervisor = new EngineSupervisor({
  port: () => serverPort(current.comfy),
  idleMinutes: () => current.engineIdleMinutes,
});

export function configureEngine(settings: AppSettings): void {
  const idle = current.engineIdleMinutes !== settings.engineIdleMinutes;
  current = settings;
  if (idle) supervisor.restartIdleTime();
}

let latest: ImageEngine | null = null;

/** Remembers the engine that drew last, to release it when the queue is through. */
export function tracked(engine: ImageEngine): ImageEngine {
  return {
    prepare: (requests, context) => engine.prepare(requests, context),
    generate: (request, target, context) => {
      latest = engine;
      return engine.generate(request, target, context);
    },
    release: () => engine.release(),
  };
}

export const jobs = new JobQueue({
  engine: {
    ready: (context) =>
      supervisor.ensureReady(context.signal, (note) => context.progress(null, note)),
    recover: (context) =>
      supervisor.recover(context.signal, (note) => context.progress(null, note)),
  },
  onIdle: async () => latest?.release(),
});

export const useJobs = () => useSyncExternalStore(jobs.subscribe, jobs.getState);

export interface EngineView {
  state: EngineState | "drawing";
  /** "Off", "Warming up", "Ready" or "Drawing 2 of 12". */
  label: string;
  problem: string | null;
}

/** What the engine is doing, in a few plain words. */
export function useEngine(): EngineView {
  const status = useSyncExternalStore(supervisor.subscribe, supervisor.getStatus);
  const { jobs: list, round } = useJobs();
  const running = list.some((j) => j.status === "running");
  if (status.state === "warming") {
    return { state: "warming", label: "Warming up", problem: null };
  }
  if (running && status.state === "ready") {
    const number = Math.min(round.done + 1, round.total);
    return { state: "drawing", label: `Drawing ${number} of ${round.total}`, problem: null };
  }
  return {
    state: status.state,
    label: status.state === "ready" ? "Ready" : "Off",
    problem: status.problem,
  };
}
