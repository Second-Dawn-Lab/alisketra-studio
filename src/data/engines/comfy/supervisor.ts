// The engine on demand: ComfyUI is started when something is to be drawn, ended after a while without drawing, and
// restarted when it crashed or hangs. The user never has to start or stop it.
//
// Only a ComfyUI the app started is ever ended without asking. One that someone else started is used as it is.

import { cancelled, EngineError } from "../image.ts";

/** Whose the program is that holds ComfyUI's port (see src-tauri/src/comfy_server.rs). */
export type Owner = "none" | "own" | "leftover" | "folder" | "other";

export interface Inspection {
  listener: Owner;
  pid: number | null;
  /** Whether a ComfyUI of the app's is running, listening or not. */
  alive: boolean;
}

/** What the platform can do with ComfyUI on this computer. */
export interface ServerPort {
  /** Whether ComfyUI answers requests. */
  answers(): Promise<boolean>;
  inspect(): Promise<Inspection>;
  /** The ComfyUI this run of the app started. */
  status(): Promise<"off" | "running" | "exited">;
  start(): Promise<void>;
  /** Ends every ComfyUI the app started, in this run or an earlier one. Resolves to whether there was one. */
  stop(): Promise<boolean>;
  /** Ends a ComfyUI someone else started from the same folder; only after the user agreed. */
  stopOther(pid: number): Promise<void>;
  /** Whether the app knows where ComfyUI is, and so can start it. */
  canStart(): boolean;
}

export type EngineState = "off" | "warming" | "ready";

export interface EngineStatus {
  state: EngineState;
  /** Why the engine could not be made ready the last time. */
  problem: string | null;
}

export const ENGINE_MESSAGES = {
  warming: "Warming up the engine, about 1 minute…",
  restarting: "The engine stopped. Restarting it, about 1 minute…",
  noFolder:
    "The engine is off, and the app does not know where ComfyUI is. Choose the ComfyUI folder in Settings.",
  otherProgram:
    "Another program is using the engine’s address. Close it, or change the address in Settings.",
  blocked: "Another copy of ComfyUI is holding the engine’s address and does not answer.",
  closed: "The engine closed while it was starting. The log (Settings, advanced options) says why.",
  slow: "The engine is taking too long to start.",
  failed: "The engine could not be started.",
};

export interface SupervisorOptions {
  /** The platform, for the current settings. */
  port(): ServerPort;
  /** Minutes without drawing after which the engine is stopped; 0 for never. */
  idleMinutes(): number;
  now?: () => number;
  sleep?: (ms: number) => Promise<void>;
  timer?: {
    set(run: () => void, ms: number): unknown;
    clear(handle: unknown): void;
  };
}

/** A first start loads Python and ComfyUI; on a slow disk that takes minutes. */
const START_LIMIT = 5 * 60 * 1000;
const POLL = 1500;

const text = (e: unknown): string =>
  e && typeof e === "object" && "message" in e
    ? String((e as { message: unknown }).message)
    : String(e);

type Progress = (note: string) => void;

export class EngineSupervisor {
  #options: SupervisorOptions;
  #status: EngineStatus = { state: "off", problem: null };
  #listeners = new Set<() => void>();
  /** Starting and stopping happen one after another. */
  #chain: Promise<unknown> = Promise.resolve();
  #operations = 0;
  /** When a start that has not finished yet was asked for. */
  #startedAt: number | null = null;
  #busy = false;
  #idle: unknown = null;

  constructor(options: SupervisorOptions) {
    this.#options = options;
  }

  getStatus = (): EngineStatus => this.#status;

  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  #set(state: EngineState, problem: string | null = this.#status.problem): void {
    if (state === this.#status.state && problem === this.#status.problem) return;
    this.#status = { state, problem };
    this.#listeners.forEach((l) => l());
  }

  #exclusive<T>(task: () => Promise<T>): Promise<T> {
    this.#operations++;
    const result = this.#chain.then(task).finally(() => {
      this.#operations--;
      this.#arm();
    });
    this.#chain = result.catch(() => {});
    return result;
  }

  /** At the app's start: a ComfyUI left over from a crash or an earlier run is ended; it is started when needed. */
  startup(): Promise<void> {
    return this.#exclusive(async () => {
      const port = this.#options.port();
      const found = await port.inspect();
      if (found.listener === "leftover" || (found.alive && found.listener !== "own")) {
        await port.stop();
      }
      this.#set((await port.answers()) ? "ready" : "off", null);
    });
  }

  /** Looks whether the engine is there, without starting or ending anything. */
  async refresh(): Promise<void> {
    if (this.#operations) return;
    const answers = await this.#options.port().answers();
    if (this.#operations) return;
    this.#set(answers ? "ready" : "off", answers ? null : this.#status.problem);
  }

  /** Resolves when the engine can draw, starting it if it is off. */
  ensureReady(signal?: AbortSignal, progress: Progress = () => {}): Promise<void> {
    return this.#exclusive(() => this.#ready(signal, progress, ENGINE_MESSAGES.warming));
  }

  /** After the engine crashed or hung: ends the app's ComfyUI and starts a fresh one. */
  recover(signal?: AbortSignal, progress: Progress = () => {}): Promise<void> {
    return this.#exclusive(async () => {
      this.#set("warming");
      progress(ENGINE_MESSAGES.restarting);
      this.#startedAt = null;
      await this.#options.port().stop();
      await this.#ready(signal, progress, ENGINE_MESSAGES.restarting);
    });
  }

  /** Ends the app's ComfyUI now. Resolves to whether there was one. */
  stop(): Promise<boolean> {
    return this.#exclusive(async () => {
      const port = this.#options.port();
      this.#startedAt = null;
      const stopped = await port.stop();
      this.#set((await port.answers()) ? "ready" : "off", null);
      return stopped;
    });
  }

  /** Ends the other ComfyUI that blocks the port, once the user agreed. */
  stopOther(pid: number): Promise<void> {
    return this.#exclusive(async () => {
      await this.#options.port().stopOther(pid);
      this.#set("off", null);
    });
  }

  /** Whether pictures are being drawn or waiting to be. Without any for a while, the engine is stopped. */
  setBusy(busy: boolean): void {
    if (busy === this.#busy) return;
    this.#busy = busy;
    this.#arm();
  }

  /** Starts the idle time again (also when the setting changed). */
  restartIdleTime(): void {
    this.#arm();
  }

  #arm(): void {
    const timer = this.#options.timer ?? {
      set: (run: () => void, ms: number): unknown => setTimeout(run, ms),
      clear: (handle: unknown) => clearTimeout(handle as ReturnType<typeof setTimeout>),
    };
    if (this.#idle !== null) timer.clear(this.#idle);
    this.#idle = null;
    const minutes = this.#options.idleMinutes();
    if (this.#busy || this.#operations || minutes <= 0) return;
    this.#idle = timer.set(() => {
      this.#idle = null;
      if (this.#busy || this.#operations) return;
      void this.#idleStop().catch((e) => console.warn("Could not stop the idle engine", e));
    }, minutes * 60_000);
  }

  /** Frees the memory. Not through #exclusive, which would start the idle time again. */
  #idleStop(): Promise<void> {
    this.#operations++;
    const result = this.#chain
      .then(async () => {
        if (this.#busy) return;
        const port = this.#options.port();
        if (await port.stop()) this.#set((await port.answers()) ? "ready" : "off", null);
      })
      .finally(() => this.#operations--);
    this.#chain = result.catch(() => {});
    return result;
  }

  async #ready(signal: AbortSignal | undefined, progress: Progress, note: string): Promise<void> {
    const check = () => {
      if (signal?.aborted) throw cancelled();
    };
    const now = this.#options.now ?? Date.now;
    const sleep =
      this.#options.sleep ?? ((ms: number) => new Promise<void>((r) => setTimeout(r, ms)));
    const port = this.#options.port();
    check();
    try {
      if (await port.answers()) {
        this.#startedAt = null;
        this.#set("ready", null);
        return;
      }
      this.#set("warming");
      progress(note);
      const found = await port.inspect();
      if (found.listener === "other") throw unreachable(ENGINE_MESSAGES.otherProgram, true);
      if (found.listener === "folder") {
        const error = unreachable(ENGINE_MESSAGES.blocked, true);
        error.blockedPid = found.pid ?? undefined;
        throw error;
      }
      // A start that is under way (an earlier job was cancelled while waiting) is simply waited for.
      const warming = this.#startedAt !== null && found.listener !== "leftover" && found.alive;
      if (!warming) {
        // Anything of the app's that is there and does not answer hangs.
        if (found.alive || found.listener !== "none") await port.stop();
        if (!port.canStart()) throw unreachable(ENGINE_MESSAGES.noFolder, true);
        check();
        await port.start();
        this.#startedAt = now();
      }
      for (;;) {
        check();
        if (await port.answers()) break;
        if ((await port.status()) === "exited") {
          await port.stop();
          this.#startedAt = null;
          throw unreachable(ENGINE_MESSAGES.closed);
        }
        if (now() - this.#startedAt! > START_LIMIT) {
          await port.stop();
          this.#startedAt = null;
          throw unreachable(ENGINE_MESSAGES.slow);
        }
        progress(note);
        await sleep(POLL);
      }
      this.#startedAt = null;
      this.#set("ready", null);
    } catch (e) {
      if (e instanceof EngineError && e.kind === "cancelled") {
        // The engine goes on starting; the next picture finds it.
        this.#set("off");
        throw e;
      }
      const error =
        e instanceof EngineError
          ? e
          : new EngineError("unreachable", text(e) || ENGINE_MESSAGES.failed, text(e));
      this.#set("off", error.message);
      throw error;
    }
  }
}

function unreachable(message: string, needsUser = false): EngineError {
  const error = new EngineError("unreachable", message);
  error.needsUser = needsUser;
  return error;
}
