// What every screen can use. Provided by AppProvider.

import { createContext, useContext } from "react";
import type { SaveQueue } from "../data/saveQueue.ts";
import type { OpenProject } from "../data/services/projects.ts";
import type { AppSettings } from "../data/settings.ts";
import type { NewProjectInput } from "../data/wizard.ts";
import type { Route } from "./routes.ts";

export interface ConfirmOptions {
  title: string;
  message: string;
  confirmLabel: string;
}

export interface ToastAction {
  label: string;
  run: () => void;
}

export interface ChatMessage {
  id: string;
  from: "you" | "studio";
  text: string;
}

export interface AppApi {
  settings: AppSettings;
  patchSettings(patch: Partial<AppSettings>): void;
  saver: SaveQueue;
  route: Route;
  navigate(route: Route): void;
  /** Leaves the settings screen for wherever it was opened from. */
  back(): void;
  project: OpenProject | null;
  busy: boolean;
  openProjectPath(path: string): Promise<void>;
  openProjectDialog(): Promise<void>;
  importDialog(): Promise<void>;
  exportDialog(): Promise<void>;
  createProject(input: NewProjectInput): Promise<void>;
  openExample(): Promise<void>;
  projectsDir(): Promise<string>;
  /** Runs a change through the autosave queue and reports a failure. Resolves to `undefined` if it failed. */
  run<T>(task: () => Promise<T>): Promise<T | undefined>;
  forceSave(): Promise<void>;
  confirm(options: ConfirmOptions): Promise<boolean>;
  toast(message: string, action?: ToastAction): void;
  chat: ChatMessage[];
  addChat(messages: ChatMessage[]): void;
}

export const AppContext = createContext<AppApi | null>(null);

export function useApp(): AppApi {
  const app = useContext(AppContext);
  if (!app) throw new Error("useApp needs an AppProvider");
  return app;
}

/** The open project, for screens that only exist inside one. */
export function useProject() {
  const app = useApp();
  if (!app.project) throw new Error("No project is open");
  return { ...app, ...app.project, db: app.project.workspace.db };
}
