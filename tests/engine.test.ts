// The engine on demand, against a pretend ComfyUI: started when needed, ended when idle, restarted once when it
// stops, and the user asked only when that does not help.

import assert from "node:assert/strict";
import test from "node:test";
import {
  EngineSupervisor,
  ENGINE_MESSAGES,
  type Owner,
  type ServerPort,
} from "../src/data/engines/comfy/supervisor.ts";
import { EngineError } from "../src/data/engines/image.ts";
import { JobQueue, type JobSpec } from "../src/data/jobs/queue.ts";

/** A computer with at most one ComfyUI on the port. */
function computer() {
  const log: string[] = [];
  const state = {
    /** Who holds the port. */
    listener: "none" as Owner,
    /** Whether a process of the app's is running. */
    alive: false,
    answers: false,
    exited: false,
    canStart: true,
    /** How many polls a start takes before it answers. */
    slowness: 2,
    waiting: 0,
    /** What happens to the next starts. */
    startsDo: [] as ("work" | "exit" | "never")[],
    starting: "work" as "work" | "exit" | "never",
  };
  const port: ServerPort = {
    async answers() {
      if (state.waiting > 0 && --state.waiting === 0) {
        if (state.starting === "work") {
          state.answers = true;
          state.listener = "own";
        } else if (state.starting === "exit") {
          state.exited = true;
          state.alive = false;
        }
      }
      return state.answers;
    },
    async inspect() {
      return {
        listener: state.listener,
        pid: state.listener === "none" ? null : 42,
        alive: state.alive,
      };
    },
    async status() {
      return state.exited ? "exited" : state.alive ? "running" : "off";
    },
    async start() {
      log.push("start");
      state.alive = true;
      state.exited = false;
      state.starting = state.startsDo.shift() ?? "work";
      state.waiting = state.slowness;
    },
    async stop() {
      const mine = state.alive || state.listener === "own" || state.listener === "leftover";
      if (!mine) return false;
      log.push("stop");
      state.alive = false;
      state.answers = false;
      state.exited = false;
      state.waiting = 0;
      state.listener = "none";
      return true;
    },
    async stopOther(pid) {
      log.push(`stop other ${pid}`);
      state.listener = "none";
    },
    canStart: () => state.canStart,
  };
  /** The process dies, as when it is killed. */
  const crash = () => {
    state.alive = false;
    state.answers = false;
    state.listener = "none";
  };
  return { log, state, port, crash };
}

function supervised(machine = computer(), idleMinutes = 5) {
  let clock = 0;
  const timers: { run: () => void; ms: number; live: boolean }[] = [];
  const supervisor = new EngineSupervisor({
    port: () => machine.port,
    idleMinutes: () => idleMinutes,
    now: () => clock,
    sleep: async () => {
      clock += 1500;
    },
    timer: {
      set: (run, ms) => {
        const timer = { run, ms, live: true };
        timers.push(timer);
        return timer;
      },
      clear: (handle) => ((handle as { live: boolean }).live = false),
    },
  });
  const idle = () => timers.filter((t) => t.live);
  const wait = () => new Promise<void>((resolve) => setImmediate(resolve));
  return { ...machine, supervisor, idle, wait };
}

test("an engine that is off is started when something is to be drawn", async () => {
  const { supervisor, log } = supervised();
  const notes: string[] = [];
  await supervisor.ensureReady(undefined, (n) => notes.push(n));
  assert.deepEqual(log, ["start"]);
  assert.equal(notes[0], ENGINE_MESSAGES.warming);
  assert.deepEqual(supervisor.getStatus(), { state: "ready", problem: null });
  await supervisor.ensureReady();
  assert.deepEqual(log, ["start"], "a running engine is simply used");
});

test("a leftover is ended at the app's start, and a fresh one started when needed", async () => {
  const machine = computer();
  Object.assign(machine.state, { listener: "leftover", alive: true, answers: true });
  const { supervisor, log } = supervised(machine);
  await supervisor.startup();
  assert.deepEqual(log, ["stop"]);
  assert.equal(supervisor.getStatus().state, "off");
  await supervisor.ensureReady();
  assert.deepEqual(log, ["stop", "start"]);

  // One that hangs and does not even listen any more.
  const hung = computer();
  Object.assign(hung.state, { listener: "none", alive: true });
  const other = supervised(hung);
  await other.supervisor.startup();
  assert.deepEqual(other.log, ["stop"]);
});

test("a ComfyUI someone else started is used, and never ended", async () => {
  const machine = computer();
  Object.assign(machine.state, { listener: "folder", answers: true });
  const { supervisor, log, idle } = supervised(machine);
  await supervisor.startup();
  await supervisor.ensureReady();
  assert.deepEqual(log, []);
  idle().at(-1)!.run();
  await new Promise<void>((resolve) => setImmediate(resolve));
  assert.deepEqual(log, []);
  assert.equal(supervisor.getStatus().state, "ready");
});

test("another copy holding the port is only closed with the user's permission", async () => {
  const machine = computer();
  machine.state.listener = "folder";
  const { supervisor, log } = supervised(machine);
  const error = await supervisor.ensureReady().then(
    () => null,
    (e: EngineError) => e,
  );
  assert.deepEqual(
    [error?.kind, error?.needsUser, error?.blockedPid, error?.message],
    ["unreachable", true, 42, ENGINE_MESSAGES.blocked],
  );
  assert.deepEqual(log, []);
  await supervisor.stopOther(42);
  await supervisor.ensureReady();
  assert.deepEqual(log, ["stop other 42", "start"]);
});

test("what cannot work says why", async () => {
  const taken = computer();
  taken.state.listener = "other";
  await assert.rejects(supervised(taken).supervisor.ensureReady(), /Another program/);

  const unknown = computer();
  unknown.state.canStart = false;
  await assert.rejects(supervised(unknown).supervisor.ensureReady(), /Choose the ComfyUI folder/);

  const broken = computer();
  broken.state.startsDo = ["exit"];
  const closed = supervised(broken);
  await assert.rejects(closed.supervisor.ensureReady(), /closed while it was starting/);
  assert.deepEqual(closed.log, ["start"]);
  assert.match(closed.supervisor.getStatus().problem!, /closed while/);

  const slow = computer();
  slow.state.startsDo = ["never"];
  await assert.rejects(supervised(slow).supervisor.ensureReady(), /too long/);
});

test("cancelling while it warms up leaves it starting, and the next picture waits for it", async () => {
  const machine = computer();
  machine.state.slowness = 4;
  const controller = new AbortController();
  const { supervisor, log } = supervised(machine);
  await assert.rejects(
    supervisor.ensureReady(controller.signal, () => controller.abort()),
    { kind: "cancelled" },
  );
  await supervisor.ensureReady();
  assert.deepEqual(log, ["start"]);
});

test("the engine is stopped after the idle time, but not while there is work", async () => {
  const { supervisor, log, idle, wait } = supervised(computer(), 5);
  supervisor.setBusy(true);
  await supervisor.ensureReady();
  assert.equal(idle().length, 0);
  supervisor.setBusy(false);
  assert.deepEqual(
    idle().map((t) => t.ms),
    [5 * 60_000],
  );
  supervisor.setBusy(true);
  assert.equal(idle().length, 0);
  supervisor.setBusy(false);
  idle()[0].run();
  await wait();
  await wait();
  assert.deepEqual(log, ["start", "stop"]);
  assert.equal(supervisor.getStatus().state, "off");

  const never = supervised(computer(), 0);
  await never.supervisor.ensureReady();
  assert.equal(never.idle().length, 0);
});

/** A queue with the supervisor as its engine, and pictures that fail while the engine is down. */
function drawing(machine = computer()) {
  const made = supervised(machine);
  const drawn: string[] = [];
  const queue = new JobQueue({
    engine: {
      ready: (c) => made.supervisor.ensureReady(c.signal, (n) => c.progress(null, n)),
      recover: (c) => made.supervisor.recover(c.signal, (n) => c.progress(null, n)),
    },
  });
  const prepared: string[] = [];
  const batch = { prepare: async () => void prepared.push("read prompts") };
  const picture = (name: string, during?: () => void): JobSpec => ({
    title: name,
    subject: name,
    batch,
    run: async () => {
      during?.();
      if (!made.state.answers)
        throw new EngineError("unreachable", "The engine stopped while drawing.");
      drawn.push(name);
    },
  });
  return { ...made, queue, drawn, prepared, picture };
}

test("a crash in the middle of a batch is recovered from without the user", async () => {
  const { queue, drawn, prepared, picture, crash, log } = drawing();
  let crashes = 1;
  queue.add([
    picture("one"),
    picture("two", () => {
      if (crashes-- > 0) crash();
    }),
    picture("three"),
  ]);
  await queue.whenIdle();
  assert.deepEqual(drawn, ["one", "two", "three"]);
  assert.deepEqual(log, ["start", "start"]);
  assert.equal(queue.getState().paused, null);
  assert.equal(prepared.length, 2, "the fresh engine is told the prompts again");
  assert.deepEqual(queue.getState().round, { done: 3, total: 3 });
});

test("when restarting does not help, the queue pauses and keeps the rest", async () => {
  const { queue, drawn, picture, crash, log } = drawing();
  queue.add([picture("one", crash), picture("two")]);
  await queue.whenIdle();
  const { jobs, paused } = queue.getState();
  assert.deepEqual(drawn, []);
  assert.deepEqual(
    jobs.map((j) => j.status),
    ["failed", "waiting"],
  );
  assert.equal(paused, "The engine stopped while drawing.");
  assert.equal(log.filter((l) => l === "start").length, 2, "restarted for the second try");
});

test("a start that fails is tried once more, then the user is asked", async () => {
  const machine = computer();
  machine.state.startsDo = ["exit"];
  const once = drawing(machine);
  once.queue.add([once.picture("one")]);
  await once.queue.whenIdle();
  assert.deepEqual(once.drawn, ["one"]);

  const dead = computer();
  dead.state.startsDo = ["exit", "exit"];
  const twice = drawing(dead);
  twice.queue.add([twice.picture("one")]);
  await twice.queue.whenIdle();
  assert.match(twice.queue.getState().paused!, /closed while it was starting/);
  assert.equal(twice.log.filter((l) => l === "start").length, 2);
});

test("what needs the user is asked at once", async () => {
  const machine = computer();
  machine.state.listener = "folder";
  const { queue, picture, log } = drawing(machine);
  queue.add([picture("one")]);
  await queue.whenIdle();
  assert.equal(queue.getState().jobs[0].problem?.blockedPid, 42);
  assert.deepEqual(log, []);
});
