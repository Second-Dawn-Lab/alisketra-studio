// App state: settings, the open project, navigation, autosave, dialogs and the actions that change which project is open.

import { applyTheme, Button } from "@seconddawn/ui";
import { useSettings, type SettingsStore } from "@seconddawn/settings";
import { useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from "react";
import { ExportDialog, QuestionDialog, type Question } from "../components/Dialogs.tsx";
import type { Workspace } from "../data/database.ts";
import type { ExportFormat } from "../data/exportFormats.ts";
import { listEpisodes } from "../data/repo/episodes.ts";
import { BlockedError } from "../data/safety.ts";
import { SaveQueue } from "../data/saveQueue.ts";
import { createExampleProject } from "../data/services/example.ts";
import * as projects from "../data/services/projects.ts";
import type { OpenProject } from "../data/services/projects.ts";
import { addRecent, type AppSettings } from "../data/settings.ts";
import { hasSeasons, type NewProjectInput } from "../data/wizard.ts";
import {
  onOpenRequest,
  onQuitRequest,
  onWindowClose,
  pickExportFile,
  pickImportFile,
  pickProjectFolder,
  setWindowTheme,
  tauriHost as host,
  type OpenRequest,
} from "../platform/tauri.ts";
import {
  AppContext,
  type AppApi,
  type ChatMessage,
  type ConfirmOptions,
  type ToastAction,
} from "./context.ts";
import { message } from "./hooks.ts";
import { jobs } from "./studio.ts";
import { episodeRoute, isProjectRoute, type Route } from "./routes.ts";

interface Toast {
  id: number;
  text: string;
  action?: ToastAction;
}

export const saver = new SaveQueue();

const pause = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export function AppProvider(props: {
  store: SettingsStore<AppSettings>;
  flushSettings: () => Promise<unknown>;
  children: ReactNode;
}) {
  const { settings, patch } = useSettings(props.store);
  const [route, setRoute] = useState<Route>({ screen: "home" });
  const [project, setProject] = useState<OpenProject | null>(null);
  const [library, setLibrary] = useState<Workspace | null>(null);
  const [busy, setBusy] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const [asking, setAsking] = useState<(Question & { id: number }) | null>(null);
  const [exporting, setExporting] = useState(false);
  // Answers the open question; `null` while none is open.
  const answer = useRef<((value: string | null) => void) | null>(null);
  const questions = useRef(0);
  const [chat, setChat] = useState<ChatMessage[]>([]);
  const projectRef = useRef<OpenProject | null>(null);
  const beforeSettings = useRef<Route>({ screen: "home" });
  const working = useRef(false);

  const toast = useCallback((text: string, action?: ToastAction) => {
    const id = Date.now() + Math.random();
    setToasts((list) => [...list.filter((t) => t.text !== text), { id, text, action }].slice(-3));
    setTimeout(() => setToasts((list) => list.filter((t) => t.id !== id)), action ? 8000 : 5000);
  }, []);

  /** One question at a time: a newer one closes the one that is open. */
  const ask = useCallback((question: Question) => {
    answer.current?.(null);
    return new Promise<string | null>((resolve) => {
      answer.current = (value) => {
        answer.current = null;
        setAsking(null);
        resolve(value);
      };
      setAsking({ ...question, id: ++questions.current });
    });
  }, []);

  const confirm = useCallback(
    async (options: ConfirmOptions) => {
      const picked = await ask({
        title: options.title,
        message: options.message,
        choices: [
          { value: "no", label: "Cancel" },
          { value: "yes", label: options.confirmLabel, tone: options.tone ?? "delete" },
        ],
      });
      return picked === "yes";
    },
    [ask],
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

  useEffect(() => {
    projects
      .openLibrary(host)
      .then(setLibrary)
      .catch((e) => {
        console.error(e);
        toast(`Could not open the studio library: ${message(e)}`);
      });
  }, [toast]);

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
    const file = await pickImportFile();
    if (!file) return;
    await exclusive("Could not import", async () => {
      await show(await projects.importProject(host, file, await projectsDir()));
      toast("Project imported");
    });
  }, [exclusive, projectsDir, show, toast]);

  /** Asks for the format; `exportAs` goes on from there. */
  const exportDialog = useCallback(async () => {
    if (projectRef.current) setExporting(true);
  }, []);

  const exportAs = useCallback(
    async (format: ExportFormat) => {
      setExporting(false);
      const current = projectRef.current;
      if (!current) return;
      const file = await pickExportFile(current.project.name, format);
      if (!file) return;
      await exclusive("Could not export", async () => {
        // Through the queue, so that no change lands in the middle of the export.
        await saver.now(() => projects.exportProject(host, current, file));
        toast(`Exported to ${file}`);
      });
    },
    [exclusive, toast],
  );

  /** A double-clicked file: imported the first time; later the user may rather have the project they already have. */
  const openRequested = useCallback(
    async (request: OpenRequest) => {
      // Wait for a project action or a question that is under way.
      while (working.current || answer.current) await pause(150);
      setExporting(false);
      if (request.folder) return openProjectPath(request.path);
      await exclusive("Could not open the file", async () => {
        const recent = props.store.getState().recentProjects.map((r) => r.path);
        const mine = await projects.findImportedCopy(host, request.path, recent);
        const picked = !mine
          ? "import"
          : await ask({
              title: "You already have this project",
              message: `Yours is in ${mine}. The file may be older or newer than yours. Importing it makes a second copy and leaves yours as it is.`,
              choices: [
                { value: "cancel", label: "Cancel" },
                { value: "import", label: "Import a copy" },
                { value: "mine", label: "Open mine", tone: "primary" },
              ],
            });
        if (picked === "mine") await show(await projects.openProject(host, mine!));
        if (picked === "import") {
          await show(await projects.importProject(host, request.path, await projectsDir()));
          toast("Project imported");
        }
      });
    },
    [ask, exclusive, openProjectPath, projectsDir, props.store, show, toast],
  );

  // Files from the system, one after another: those that started the app and those that arrive while it runs.
  const latestOpen = useRef(openRequested);
  latestOpen.current = openRequested;
  const openQueue = useRef<Promise<unknown>>(Promise.resolve());
  useEffect(
    () =>
      onOpenRequest((request) => {
        openQueue.current = openQueue.current
          .then(() => latestOpen.current(request))
          .catch((e) => console.error(e));
      }),
    [],
  );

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
        // A refusal says all there is to say.
        if (!(e instanceof BlockedError)) toast(`That did not work: ${message(e)}`);
        // Under advanced options, also which words of which list were found.
        else toast([e.message, settings.showAdvanced ? e.detail : ""].filter(Boolean).join(" "));
        return undefined;
      }
    },
    [settings.showAdvanced, toast],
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

  /** Saves everything before the app goes away. `false`: stay. */
  const saveBeforeClosing = useCallback(async () => {
    // An import or export under way may finish first (unless it is waiting for an answer).
    while (working.current && !answer.current) await pause(100);
    const drawing = jobs
      .getState()
      .jobs.filter((j) => j.status === "running" || j.status === "waiting");
    if (drawing.length) {
      const quit = await confirm({
        title: "Quit while pictures are being drawn?",
        message: `${drawing.length} ${drawing.length === 1 ? "picture is" : "pictures are"} not finished and will be cancelled. A ComfyUI started by the app stops too.`,
        confirmLabel: "Cancel them and quit",
      });
      if (!quit) return false;
      // Tell ComfyUI, but do not let a silent one hold the app open.
      jobs.cancelAll();
      await Promise.race([jobs.whenIdle(), pause(3000)]);
    }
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
  }, [confirm, props.flushSettings]);

  // The window being closed (close button, Alt+F4, taskbar), and Quit on macOS (Cmd+Q).
  useEffect(() => onWindowClose(saveBeforeClosing), [saveBeforeClosing]);
  useEffect(() => onQuitRequest(saveBeforeClosing), [saveBeforeClosing]);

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
      library,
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
      library,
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
      {exporting && (
        <ExportDialog
          onCancel={() => setExporting(false)}
          onExport={(format) => void exportAs(format)}
        />
      )}
      {asking && (
        <QuestionDialog
          key={asking.id}
          question={asking}
          onAnswer={(value) => answer.current?.(value)}
        />
      )}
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
