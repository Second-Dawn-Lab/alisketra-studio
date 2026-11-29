// Looks after the engine while the app runs: ends a leftover at the start, watches whether it is there, tells it when
// there is work, and asks the user in the one case it cannot help itself.

import { useEffect, useRef, type ReactNode } from "react";
import { useApp } from "./context.ts";
import { configureEngine, jobs, supervisor } from "./studio.ts";

/** How often to look whether an engine is there. */
const LOOK_EVERY = 8000;

export function StudioProvider({ children }: { children: ReactNode }) {
  const { settings, confirm, toast } = useApp();
  configureEngine(settings);

  useEffect(() => {
    void supervisor.startup().catch((e) => console.warn("Could not look for the engine", e));
    const timer = setInterval(
      () => void supervisor.refresh().catch((e) => console.warn(e)),
      LOOK_EVERY,
    );
    return () => clearInterval(timer);
  }, []);

  useEffect(
    () => void supervisor.refresh().catch((e) => console.warn(e)),
    [settings.comfy.address],
  );

  // Pictures waiting or being drawn keep the engine running.
  useEffect(() => {
    const tell = () => {
      const { jobs: list, paused } = jobs.getState();
      supervisor.setBusy(
        list.some((j) => j.status === "running" || (j.status === "waiting" && !paused)),
      );
    };
    tell();
    return jobs.subscribe(tell);
  }, []);

  // Restarting did not help, or something needs the user's permission.
  const ask = useRef({ confirm, toast });
  ask.current = { confirm, toast };
  useEffect(() => {
    let paused: string | null = null;
    return jobs.subscribe(() => {
      const state = jobs.getState();
      if (state.paused === paused) return;
      paused = state.paused;
      if (paused === null) return;
      const failed = [...state.jobs].reverse().find((j) => j.status === "failed");
      if (!failed?.problem) return;
      const { message, blockedPid } = failed.problem;
      void (async () => {
        const yes = await ask.current.confirm(
          blockedPid
            ? {
                title: "The engine’s address is taken",
                message: `${message} Close that copy and start a fresh one? Anything it is doing is lost.`,
                confirmLabel: "Close it and continue",
                tone: "primary",
              }
            : {
                title: "The engine could not draw",
                message: `${message} The pictures still waiting are kept.`,
                confirmLabel: "Try again",
                tone: "primary",
              },
        );
        if (!yes) return;
        try {
          if (blockedPid) await supervisor.stopOther(blockedPid);
          jobs.retry(failed.id);
        } catch (e) {
          console.warn(e);
          ask.current.toast("The other copy could not be closed.");
        }
      })();
    });
  }, []);

  return children;
}
