// An engine that draws nothing, for tests: it "writes" a small file and records what it was asked.

import {
  cancelled,
  EngineError,
  type ImageEngine,
  type ImageRequest,
  type ImageSource,
  type ProblemKind,
} from "./image.ts";

export interface FakeEngine extends ImageEngine {
  /** Everything that happened, in order: "prepare 4", "generate 7", "release". */
  log: string[];
  requests: ImageRequest[];
  /** Makes the next `count` pictures fail this way. */
  failNext(kind: ProblemKind, count?: number): void;
  /** Holds every picture until `finish` or `finishAll` lets it go. */
  hold(): void;
  finish(): void;
  finishAll(): void;
}

export function createFakeEngine(write: (target: ImageSource) => Promise<void>): FakeEngine {
  const log: string[] = [];
  const requests: ImageRequest[] = [];
  let failure: { kind: ProblemKind; left: number } | null = null;
  let holding = false;
  const held: (() => void)[] = [];

  return {
    log,
    requests,
    failNext: (kind, count = 1) => (failure = { kind, left: count }),
    hold: () => (holding = true),
    finish: () => held.shift()?.(),
    finishAll() {
      holding = false;
      for (const release of held.splice(0)) release();
    },
    async prepare(batch) {
      log.push(`prepare ${batch.length}`);
    },
    async generate(request, target, context) {
      log.push(`generate ${request.seed}`);
      requests.push(request);
      context.progress(0.5, "Drawing");
      if (holding) {
        await new Promise<void>((resolve, reject) => {
          held.push(resolve);
          context.signal.addEventListener("abort", () => reject(cancelled()), { once: true });
        });
      }
      if (context.signal.aborted) throw cancelled();
      if (failure && failure.left > 0) {
        failure.left--;
        throw new EngineError(failure.kind, `fake ${failure.kind}`);
      }
      await write(target);
      return {
        prompt: request.prompt,
        seed: request.seed,
        engine: "comfyui",
        modelLabel: "Fake-Model",
        model: "fake-model",
        workflow: request.kind,
        workflowVersion: 1,
        references: request.references.map((r) => r.path),
        seconds: 1.5,
      };
    },
    async release() {
      log.push("release");
    },
  };
}
