// Autosave. Every change goes through one queue, so writes happen in the order they were made:
//   later(key, task)  a text field: waits for a pause in typing; a newer task for the same key replaces an older one.
//   now(task)         an action (add, delete, reorder): writes pending text first, then runs.
//   flush()           writes everything now (Ctrl/Cmd+S, leaving a screen, closing the window).
// A failed text write is kept and tried again on the next flush.

export type SaveState = "saved" | "saving" | "error";
type Task = () => Promise<unknown>;

interface Pending {
  task: Task;
  timer: ReturnType<typeof setTimeout> | null;
}

export class SaveQueue {
  #pending = new Map<string, Pending>();
  #running = new Map<string, number>();
  #chain: Promise<unknown> = Promise.resolve();
  #active = 0;
  #listeners = new Set<() => void>();
  #changeListeners = new Set<() => void>();
  #state: SaveState = "saved";
  #error: unknown = null;
  #delay: number;

  constructor(delay = 350) {
    this.#delay = delay;
  }

  getState = (): SaveState => this.#state;
  getError = (): unknown => this.#error;

  /** Told whenever the save state changes. */
  subscribe = (listener: () => void): (() => void) => {
    this.#listeners.add(listener);
    return () => this.#listeners.delete(listener);
  };

  /** Told after every completed write, so views can read the data again. */
  onChange = (listener: () => void): (() => void) => {
    this.#changeListeners.add(listener);
    return () => this.#changeListeners.delete(listener);
  };

  /** Whether a write for `key` is waiting, running or failed: the view's own value is newer than the stored one. */
  isPending(key: string): boolean {
    return this.#pending.has(key) || (this.#running.get(key) ?? 0) > 0;
  }

  later(key: string, task: Task): void {
    this.#clearTimer(key);
    const timer = setTimeout(() => void this.#startPending(key), this.#delay);
    this.#pending.set(key, { task, timer });
    this.#update();
  }

  /** Forgets a pending write, for a row that is being deleted. */
  cancel(key: string): void {
    this.#clearTimer(key);
    this.#pending.delete(key);
    this.#update();
  }

  /** Gives up every write that is waiting or failed, when the user leaves without saving. */
  discard(): void {
    for (const key of [...this.#pending.keys()]) this.#clearTimer(key);
    this.#pending.clear();
    this.#error = null;
    this.#update();
  }

  /** Resolves with the task's result; rejects if it fails (the state shows "error" until a later write succeeds). */
  now<T>(task: () => Promise<T>): Promise<T> {
    for (const key of [...this.#pending.keys()]) void this.#startPending(key);
    return this.#enqueue(task);
  }

  /** Writes everything that is waiting. Rejects if something could not be saved. */
  async flush(): Promise<void> {
    const started = [...this.#pending.keys()].map((key) => this.#startPending(key));
    const results = await Promise.all(started);
    await this.#chain;
    if (results.includes(false)) throw this.#error;
  }

  #clearTimer(key: string): void {
    const timer = this.#pending.get(key)?.timer;
    if (timer) clearTimeout(timer);
  }

  async #startPending(key: string): Promise<boolean> {
    const entry = this.#pending.get(key);
    if (!entry) return true;
    this.#clearTimer(key);
    this.#pending.delete(key);
    this.#running.set(key, (this.#running.get(key) ?? 0) + 1);
    try {
      await this.#enqueue(entry.task);
      return true;
    } catch {
      // Keep it for a retry, unless the user has typed something newer meanwhile.
      if (!this.#pending.has(key)) this.#pending.set(key, { task: entry.task, timer: null });
      return false;
    } finally {
      this.#running.set(key, (this.#running.get(key) ?? 1) - 1);
      this.#update();
    }
  }

  #enqueue<T>(task: () => Promise<T>): Promise<T> {
    this.#active++;
    this.#update();
    const result = this.#chain.then(task);
    this.#chain = result.then(
      () => {
        this.#error = null;
        this.#active--;
        this.#update();
        this.#changeListeners.forEach((l) => l());
      },
      (e) => {
        this.#error = e;
        this.#active--;
        this.#update();
        this.#changeListeners.forEach((l) => l());
      },
    );
    return result;
  }

  #update(): void {
    const waiting = [...this.#pending.values()].some((p) => p.timer !== null);
    const state: SaveState =
      this.#active > 0 || waiting ? "saving" : this.#error ? "error" : "saved";
    if (state !== this.#state) {
      this.#state = state;
      this.#listeners.forEach((l) => l());
    }
  }
}
