// The top bar: home, breadcrumb, whether everything is saved, and the project actions.

import { Button } from "@seconddawn/ui";
import { useSyncExternalStore, type ReactNode } from "react";
import { useApp } from "../app/context.ts";
import { useQuery } from "../app/hooks.ts";
import { isProjectRoute, type Route } from "../app/routes.ts";
import { listEpisodes } from "../data/repo/episodes.ts";
import { EPISODE_TABS } from "../data/status.ts";
import { hasSeasons } from "../data/wizard.ts";
import { Logo } from "./Logo.tsx";

interface Crumb {
  label: string;
  to?: Route;
}

function useCrumbs(): Crumb[] {
  const { route, project } = useApp();
  const { data: episodes } = useQuery(
    async () => (project ? listEpisodes(project.workspace.db) : []),
    [project?.path],
  );
  if (route.screen === "wizard") return [{ label: "New project" }];
  if (route.screen === "settings") return [{ label: "Settings" }];
  if (!isProjectRoute(route) || !project) return [];
  const seasons = hasSeasons(project.project.kind);
  const root: Crumb = {
    label: project.project.name,
    to: seasons ? { screen: "season" } : undefined,
  };
  switch (route.screen) {
    case "season":
      return [root, { label: "Season 1" }];
    case "season-story":
      return [root, { label: "Season 1", to: { screen: "season" } }, { label: "Season story" }];
    case "cast":
      return [root, { label: "Cast" }];
    case "places":
      return [root, { label: "Places" }];
    case "bible":
      return [root, { label: "Story bible" }];
    case "episode": {
      const index = episodes?.findIndex((e) => e.id === route.episodeId) ?? -1;
      const tab = { label: EPISODE_TABS.find((t) => t.id === route.tab)!.label };
      if (!seasons) return [root, tab];
      const episode = index >= 0 ? `Episode ${index + 1}: ${episodes![index].title}` : "Episode";
      return [root, { label: "Season 1", to: { screen: "season" } }, { label: episode }, tab];
    }
  }
}

function SaveIndicator() {
  const { saver, forceSave } = useApp();
  const state = useSyncExternalStore(saver.subscribe, saver.getState);
  if (state === "error") {
    return (
      <button type="button" className="saved saved--error" onClick={() => void forceSave()}>
        Not saved. Try again
      </button>
    );
  }
  return (
    <span className="saved" role="status">
      {state === "saving" ? "Saving…" : "Saved ✓"}
    </span>
  );
}

export function TopBar() {
  const app = useApp();
  const crumbs = useCrumbs();
  const inProject = isProjectRoute(app.route) && app.project !== null;

  const crumb = (c: Crumb, i: number): ReactNode => (
    <li key={i}>
      {c.to && i < crumbs.length - 1 ? (
        <button type="button" onClick={() => app.navigate(c.to!)}>
          {c.label}
        </button>
      ) : (
        <span>{c.label}</span>
      )}
    </li>
  );

  return (
    <header className="topbar chrome">
      <button
        type="button"
        className="brand"
        onClick={() => app.navigate({ screen: "home" })}
        title="All projects"
      >
        <Logo size={32} />
        <span className="brand__name">Alisketra Studio</span>
      </button>
      <nav aria-label="Breadcrumb" className="crumbs">
        <ol>{crumbs.map(crumb)}</ol>
      </nav>
      {inProject && (
        <>
          <SaveIndicator />
          <Button onClick={() => void app.exportDialog()} disabled={app.busy}>
            Export project
          </Button>
          <Button
            aria-pressed={app.settings.chatOpen}
            onClick={() => app.patchSettings({ chatOpen: !app.settings.chatOpen })}
          >
            Ask the studio
          </Button>
        </>
      )}
      {app.route.screen !== "settings" && (
        <Button onClick={() => app.navigate({ screen: "settings" })}>Settings</Button>
      )}
    </header>
  );
}
