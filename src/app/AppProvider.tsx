// App state: settings, the open project, navigation, autosave, dialogs and the actions that change which project is open.

import { Button, Dialog } from "@seconddawn/ui";
import { applyTheme } from "@seconddawn/ui";
import { useSettings, type SettingsStore } from "@seconddawn/settings";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { listEpisodes } from "../data/repo/episodes.ts";
import { SaveQueue } from "../data/saveQueue.ts";
import { createExampleProject } from "../data/services/example.ts";
import * as projects from "../data/services/projects.ts";
import type { OpenProject } from "../data/services/projects.ts";
import { addRecent, type AppSettings } from "../data/settings.ts";
import { hasSeasons, type NewProjectInput } from "../data/wizard.ts";
import {
  onWindowClose,
  pickExportZip,
  pickImportZip,
  pickProjectFolder,
  setWindowTheme,
  tauriHost as host,
} from "../platform/tauri.ts";
import {
  AppContext,
  type AppApi,
  type ChatMessage,
  type ConfirmOptions,
  type ToastAction,
} from "./context.ts";
import { message } from "./hooks.ts";
import { episodeRoute, isProjectRoute, type Route } from "./routes.ts";

interface Toast {
  id: number;
  text: string;
  action?: ToastAction;
}

export const saver = new SaveQueue();

export function AppProvider(props: {
  store: SettingsStore<AppSettings>;
  flushSettings: () => Promise<unknown>;
  children: ReactNode;
}) {
  const { settings, patch } = useSettings(props.store);
  const [route, setRoute] = useState<Route>({ screen: "home" });
  const [project, setProject] = useState<OpenProject | null>(null);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [asking, setAsking] = useState<
    (ConfirmOptions & { answer: (yes: boolean) => void }) | null
  >(null);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const projectRef = useRef<OpenProject | null>(null);
  const beforeSettings = useRef<Route>({ screen: "home" });
  const working = useRef(false);

  const toast = useCallback((text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.filter((t) => t.text !== text), { id, text, action }].slice(-3));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), action ? 8000 : 5000);
  }, []);

  const confirm = useCallback(
    (options: ConfirmOptions) =>
      new Promise<boolean>((resolve) => {
        setAsking({
          ...options,
          answer: (yes) => {
            setAsking(null);
            resolve(yes);
          },
        });
      }),
    [],
  );

  const patchSettings = useCallback(
    (change: Partial<AppSettings>) => {
      patch(change).catch((e) => toast(`Could not save the settings: ${message(e)}`));
    },
    [patch, toast],
  );

  useEffect(() => {
    applyTheme(settings.theme);
    setWindowTheme(settings.theme);
  }, [settings.theme]);

  const flushQuietly = useCallback(
    () => saver.flush().catch((e) => toast(`Not saved: ${message(e)}`)),
    [toast],
  );

  const go = useCallback((next: Route) => {
    setRoute((current) => {
      if (next.screen === "settings" && current.screen !== "settings")
        beforeSettings.current = current;
      return next;
    });
  }, []);

  /** Home is outside every project: save, then close the one that is open. */
  const leaveProject = useCallback(async () => {
    try {
      await saver.flush();
    } catch (e) {
      const leave = await confirm({
        title: "Leave without saving?",
        message: `Some changes could not be saved: ${message(e)}`,
        confirmLabel: "Leave anyway",
      });
      if (!leave) return;
      saver.discard();
    }
    const closing = projectRef.current;
    projectRef.current = null;
    setProject(null);
    go({ screen: "home" });
    if (closing) await host.closeWorkspace(closing.path);
  }, [confirm, go]);

  const navigate = useCallback(
    (next: Route) => {
      if (next.screen === "home" && projectRef.current) {
        void leaveProject();
        return;
      }
      void flushQuietly();
      go(next);
    },
    [flushQuietly, go, leaveProject],
  );

  const back = useCallback(() => {
    const target = beforeSettings.current;
    navigate(isProjectRoute(target) && !projectRef.current ? { screen: "home" } : target);
  }, [navigate]);

  const projectsDir = useCallback(
    async () => props.store.getState().projectsDir || host.defaultProjectsDir(),
    [props.store],
  );

  /** Makes an opened project the current one and shows its first screen. */
  const show = useCallback(
    async (next: OpenProject) => {
      const previous = projectRef.current;
      projectRef.current = next;
      let first: Route = { screen: "season" };
      if (!hasSeasons(next.project.kind)) {
        const [only] = await listEpisodes(next.workspace.db);
        if (only) first = episodeRoute(only);
      }
      setProject(next);
      setChat([]);
      setRoute(first);
      if (previous) await host.closeWorkspace(previous.path);
      await patch({
        recentProjects: addRecent(
          props.store.getState().recentProjects,
          next.path,
          next.project.name,
        ),
      });
    },
    [patch, props.store],
  );

  /** One project action at a time, with errors reported. */
  const exclusive = useCallback(
    async (what: string, task: () => Promise<void>) => {
      if (working.current) return;
      working.current = true;
      setBusy(true);
      try {
        await saver.flush();
        await task();
      } catch (e) {
        console.error(e);
        toast(`${what}: ${message(e)}`);
      } finally {
        working.current = false;
        setBusy(false);
      }
    },
    [toast],
  );

  const openProjectPath = useCallback(
    (path: string) =>
      exclusive("Could not open the project", async () =>
        show(await projects.openProject(host, path)),
      ),
    [exclusive, show],
  );

  const openProjectDialog = useCallback(async () => {
    const path = await pickProjectFolder(await projectsDir());
    if (path) await openProjectPath(path);
  }, [openProjectPath, projectsDir]);

  const importDialog = useCallback(async () => {
    const zip = await pickImportZip();
    if (!zip) return;
    await exclusive("Could not import", async () => {
      await show(await projects.importProject(host, zip, await projectsDir()));
      toast("Project imported");
    });
  }, [exclusive, projectsDir, show, toast]);

  const exportDialog = useCallback(async () => {
    const current = projectRef.current;
    if (!current) return;
    const zip = await pickExportZip(current.project.name);
    if (!zip) return;
    await exclusive("Could not export", async () => {
      // Through the queue, so that no change lands in the middle of the export.
      await saver.now(() => projects.exportProject(host, current, zip));
      toast(`Exported to ${zip}`);
    });
  }, [exclusive, toast]);

  const createProject = useCallback(
    (input: NewProjectInput) =>
      exclusive("Could not create the project", async () => {
        const path = await projects.createProject(host, await projectsDir(), input);
        await show(await projects.openProject(host, path));
      }),
    [exclusive, projectsDir, show],
  );

  const openExample = useCallback(
    () =>
      exclusive("Could not create the example", async () => {
        const path = await createExampleProject(host, await projectsDir());
        await show(await projects.openProject(host, path));
      }),
    [exclusive, projectsDir, show],
  );

  const run = useCallback(
    async <T,>(task: () => Promise<T>): Promise<T | undefined> => {
      try {
        return await saver.now(task);
      } catch (e) {
        console.error(e);
        toast(`That did not work: ${message(e)}`);
        return undefined;
      }
    },
    [toast],
  );

  const forceSave = useCallback(async () => {
    try {
      await saver.flush();
      await props.flushSettings();
    } catch (e) {
      toast(`Not saved: ${message(e)}`);
    }
  }, [props, toast]);

  // Ctrl/Cmd+S saves at once; losing focus does too, in case the app is quit from the menu or the system.
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if ((e.ctrlKey || e.metaKey) && !e.altKey && e.key.toLowerCase() === "s") {
        e.preventDefault();
        void forceSave();
      }
    };
    const onLeave = () => void flushQuietly();
    window.addEventListener("keydown", onKey);
    window.addEventListener("blur", onLeave);
    document.addEventListener("visibilitychange", onLeave);
    return () => {
      window.removeEventListener("keydown", onKey);
      window.removeEventListener("blur", onLeave);
      document.removeEventListener("visibilitychange", onLeave);
    };
  }, [forceSave, flushQuietly]);

  useEffect(
    () =>
      onWindowClose(async () => {
        try {
          await saver.flush();
          await props.flushSettings();
          return true;
        } catch (e) {
          return confirm({
            title: "Close without saving?",
            message: `Some changes could not be saved: ${message(e)}`,
            confirmLabel: "Close anyway",
          });
        }
      }),
    [confirm, props.flushSettings],
  );

  const addChat = useCallback(
    (messages: ChatMessage[]) => setChat((list) => [...list, ...messages]),
    [],
  );

  const api = useMemo<AppApi>(
    () => ({
      settings,
      patchSettings,
      saver,
      route,
      navigate,
      back,
      project,
      busy,
      openProjectPath,
      openProjectDialog,
      importDialog,
      exportDialog,
      createProject,
      openExample,
      projectsDir,
      run,
      forceSave,
      confirm,
      toast,
      chat,
      addChat,
    }),
    [
      settings,
      patchSettings,
      route,
      navigate,
      back,
      project,
      busy,
      openProjectPath,
      openProjectDialog,
      importDialog,
      exportDialog,
      createProject,
      openExample,
      projectsDir,
      run,
      forceSave,
      confirm,
      toast,
      chat,
      addChat,
    ],
  );

  return (
    <AppContext.Provider value={api}>
      {props.children}
      <Dialog
        open={asking !== null}
        title={asking?.title ?? ""}
        onClose={() => asking?.answer(false)}
        footer={
          <>
            <Button autoFocus onClick={() => asking?.answer(false)}>
              Cancel
            </Button>
            <Button className="btn-delete" onClick={() => asking?.answer(true)}>
              {asking?.confirmLabel}
            </Button>
          </>
        }
      >
        <p>{asking?.message}</p>
      </Dialog>
      <div className="toasts" role="status" aria-live="polite">
        {toasts.map((t) => (
          <div key={t.id} className="toast">
            <span>{t.text}</span>
            {t.action && (
              <Button
                onClick={() => {
                  setToasts((list) => list.filter((x) => x.id !== t.id));
                  t.action!.run();
                }}
              >
                {t.action.label}
              </Button>
            )}
            <button
              type="button"
              className="toast__close"
              aria-label="Dismiss"
              onClick={() => setToasts((list) => list.filter((x) => x.id !== t.id))}
            >
              ×
            </button>
          </div>
        ))}
      </div>
    </AppContext.Provider>
  );
}
