import assert from "node:assert/strict";
import test from "node:test";
import { cancelled, EngineError, type RunContext } from "../src/data/engines/image.ts";
import { JobQueue, type Batch, type JobSpec } from "../src/data/jobs/queue.ts";

const tick = () => new Promise((resolve) => setImmediate(resolve));

/** A job that ends when the test says so. */
function controlled(title: string, log: string[], batch?: Batch) {
  let end!: (error?: Error) => void;
  const spec: JobSpec = {
    title,
    subject: "s",
    batch,
    run: (context: RunContext) =>
      new Promise<void>((resolve, reject) => {
        log.push(`start ${title}`);
        end = (error) => (error ? reject(error) : resolve());
        context.signal.addEventListener("abort", () => reject(cancelled()), { once: true });
      }),
  };
  return { spec, end: (error?: Error) => end(error) };
}

const states = (queue: JobQueue) => queue.getState().jobs.map((j) => `${j.title} ${j.status}`);

test("one job at a time, one preparation per batch, memory freed at the end", async () => {
  const log: string[] = [];
  const queue = new JobQueue({ onIdle: async () => void log.push("free") });
  const batch: Batch = { prepare: async () => void log.push("prepare") };
  const [a, b] = [controlled("a", log, batch), controlled("b", log, batch)];
  queue.add([a.spec, b.spec]);
  await tick();
  assert.deepEqual(states(queue), ["a running", "b waiting"]);
  a.end();
  await tick();
  assert.deepEqual(states(queue), ["a done", "b running"]);
  assert.ok(!log.includes("free"));
  b.end();
  await queue.whenIdle();
  assert.deepEqual(log, ["prepare", "start a", "start b", "free"]);
});

test("waiting and running jobs can be cancelled, and retried", async () => {
  const log: string[] = [];
  const queue = new JobQueue();
  const [a, b, c] = ["a", "b", "c"].map((t) => controlled(t, log));
  const [idA, idB] = queue.add([a.spec, b.spec, c.spec]);
  await tick();
  queue.cancel(idB);
  queue.cancel(idA);
  await tick();
  assert.deepEqual(states(queue), ["a cancelled", "b cancelled", "c running"]);
  queue.retry(idB);
  assert.deepEqual(states(queue), ["a cancelled", "c running", "b waiting"]);
  c.end();
  await tick();
  b.end();
  await queue.whenIdle();
  assert.deepEqual(states(queue), ["a cancelled", "c done", "b done"]);
  queue.clearFinished();
  assert.deepEqual(states(queue), []);
});

test("a failed job does not stop the others", async () => {
  const log: string[] = [];
  const queue = new JobQueue();
  const [a, b] = [controlled("a", log), controlled("b", log)];
  queue.add([a.spec, b.spec]);
  await tick();
  a.end(new EngineError("memory", "Out of memory."));
  await tick();
  assert.deepEqual(states(queue), ["a failed", "b running"]);
  assert.deepEqual(queue.getState().jobs[0].problem, { kind: "memory", message: "Out of memory." });
  b.end(new Error("EPERM: raw detail"));
  await queue.whenIdle();
  assert.doesNotMatch(queue.getState().jobs[1].problem!.message, /EPERM/);
});

test("an engine that stops answering pauses the queue until it is back", async () => {
  const log: string[] = [];
  let freed = 0;
  const queue = new JobQueue({ onIdle: async () => void freed++ });
  const [a, b] = [controlled("a", log), controlled("b", log)];
  const [idA] = queue.add([a.spec, b.spec]);
  await tick();
  a.end(new EngineError("unreachable", "ComfyUI stopped."));
  await queue.whenIdle();
  assert.deepEqual(states(queue), ["a failed", "b waiting"]);
  assert.equal(queue.getState().paused, "ComfyUI stopped.");
  assert.equal(freed, 0);

  queue.resume();
  await tick();
  assert.deepEqual(states(queue), ["a failed", "b running"]);
  queue.retry(idA);
  b.end();
  await tick();
  a.end();
  await queue.whenIdle();
  assert.deepEqual(states(queue), ["b done", "a done"]);
  assert.equal(freed, 1);
});

test("a batch whose preparation failed is prepared again", async () => {
  let attempts = 0;
  const queue = new JobQueue();
  const batch: Batch = {
    prepare: async () => {
      if (++attempts === 1) throw new EngineError("unreachable", "down");
    },
  };
  const [id] = queue.add([{ title: "a", subject: "s", batch, run: async () => {} }]);
  await queue.whenIdle();
  assert.deepEqual(states(queue), ["a failed"]);
  queue.retry(id);
  await queue.whenIdle();
  assert.deepEqual(states(queue), ["a done"]);
  assert.equal(attempts, 2);
});

test("a cancelled job is only cancelled, whatever the engine says while it stops", async () => {
  const queue = new JobQueue();
  const spec: JobSpec = {
    title: "a",
    subject: "s",
    run: (context: RunContext) =>
      new Promise<void>((_, reject) => {
        const failure = new EngineError("failed", "The engine could not draw this picture.");
        context.signal.addEventListener("abort", () => reject(failure), { once: true });
      }),
  };
  const [id] = queue.add([spec]);
  await tick();
  queue.cancel(id);
  await queue.whenIdle();
  const [job] = queue.getState().jobs;
  assert.deepEqual([job.status, job.problem], ["cancelled", null]);
});

test("what is left of earlier tries goes when asked again, and can be put away", async () => {
  const log: string[] = [];
  const queue = new JobQueue();
  const job = (title: string, of?: string) => {
    const one = controlled(title, log);
    return { ...one, spec: { ...one.spec, of } };
  };
  const [empty, redo, other] = [job("empty"), job("redo", "picture-1"), job("other", "picture-2")];
  const ids = queue.add([empty.spec, redo.spec, other.spec]);
  for (const id of [...ids].reverse()) queue.cancel(id);
  await queue.whenIdle();
  assert.deepEqual(
    queue.getState().jobs.map((j) => j.of),
    [null, "picture-1", "picture-2"],
  );
  const again = job("redo again", "picture-1");
  const [running] = queue.add([again.spec]);
  assert.deepEqual(states(queue), ["empty cancelled", "other cancelled", "redo again waiting"]);
  queue.remove(running);
  await tick();
  // A job under way stays.
  queue.remove(running);
  assert.equal(queue.getState().jobs.length, 3);
  queue.remove(ids[2]);
  again.end();
  await queue.whenIdle();
  assert.deepEqual(states(queue), ["empty cancelled", "redo again done"]);
});
