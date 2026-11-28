// Reading data and editing text fields with autosave.

import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from "react";
import { useApp } from "./context.ts";

/**
 * Loads data and loads it again after every saved change. `deps` name what the loader depends on.
 * `data` is `undefined` until the first load.
 */
export function useQuery<T>(load: () => Promise<T>, deps: unknown[]) {
  const { saver, toast } = useApp();
  const revision = useRevision(saver.onChange);
  const [data, setData] = useState<T>();
  const loader = useRef(load);
  loader.current = load;
  // Only the newest request may set the data.
  const latest = useRef(0);

  const reload = useCallback(async () => {
    const request = ++latest.current;
    try {
      const next = await loader.current();
      if (request === latest.current) setData(() => next);
    } catch (e) {
      // A view that is being replaced may ask a project that has just closed.
      if (request === latest.current) {
        console.error(e);
        toast(`Could not read the project: ${message(e)}`);
      }
    }
  }, [toast]);

  useEffect(() => {
    void reload();
    return () => {
      latest.current++;
    };
  }, [reload, revision, ...deps]);

  return { data, reload };
}

function useRevision(onChange: (listener: () => void) => () => void): number {
  const count = useRef(0);
  const subscribe = useCallback(
    (notify: () => void) =>
      onChange(() => {
        count.current++;
        notify();
      }),
    [onChange],
  );
  return useSyncExternalStore(subscribe, () => count.current);
}

/**
 * The value of a text field: typing shows at once and is saved after a pause. While a save is waiting, the typed text
 * wins over the stored one. `key` identifies the field, e.g. "story:<episode id>".
 */
export function useDraft(key: string, stored: string, save: (value: string) => Promise<unknown>) {
  const { saver } = useApp();
  const [draft, setDraft] = useState(stored);

  useEffect(() => {
    if (!saver.isPending(key)) setDraft(stored);
  }, [saver, key, stored]);

  const change = (next: string) => {
    setDraft(next);
    saver.later(key, () => save(next));
  };
  return [draft, change] as const;
}

export const message = (e: unknown): string => (e instanceof Error ? e.message : String(e));
