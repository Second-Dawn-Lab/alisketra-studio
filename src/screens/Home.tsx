// Projects home: the recent projects as cards.

import { Button } from "@seconddawn/ui";
import { useEffect, useState } from "react";
import { useApp } from "../app/context.ts";
import { message } from "../app/hooks.ts";
import { Logo } from "../components/Logo.tsx";
import { Mascot } from "../components/Mascot.tsx";
import { readProjectSummary, type ProjectSummary } from "../data/services/projects.ts";
import { removeRecent } from "../data/settings.ts";
import { KIND_LABELS } from "../data/wizard.ts";
import type { RecentProject } from "../data/database.ts";
import { tauriHost } from "../platform/tauri.ts";

type Loaded = ProjectSummary | { error: string };

function useSummaries(recent: RecentProject[]) {
  const [summaries, setSummaries] = useState<Record<string, Loaded>>({});
  const paths = recent.map((r) => r.path).join("\n");
  useEffect(() => {
    let live = true;
    // One after another: no need to open thirty databases at once.
    void (async () => {
      for (const path of paths ? paths.split("\n") : []) {
        const summary = await readProjectSummary(tauriHost, path).catch((e) => ({
          error: message(e),
        }));
        if (!live) return;
        setSummaries((all) => ({ ...all, [path]: summary }));
      }
    })();
    return () => {
      live = false;
    };
  }, [paths]);
  return summaries;
}

export function Home() {
  const app = useApp();
  const recent = app.settings.recentProjects;
  const summaries = useSummaries(recent);

  const remove = async (item: RecentProject) => {
    const yes = await app.confirm({
      title: `Remove "${item.name}" from the list?`,
      message:
        "The project folder stays on your computer. You can open it again with “Open project folder”.",
      confirmLabel: "Remove from list",
    });
    if (yes)
      app.patchSettings({ recentProjects: removeRecent(app.settings.recentProjects, item.path) });
  };

  return (
    <main className="page page--wide">
      <header className="page-header">
        <div className="home-title">
          <Logo size={76} />
          <div>
            <h1>Your projects</h1>
            <p className="muted">Pick up where you left off, or start something new.</p>
          </div>
        </div>
        <div className="page-header__actions">
          <Button onClick={() => app.navigate({ screen: "actors" })}>Actors</Button>
          <Button onClick={() => app.navigate({ screen: "styles" })}>Styles</Button>
          <Button onClick={() => void app.openProjectDialog()} disabled={app.busy}>
            Open project folder
          </Button>
          <Button onClick={() => void app.importDialog()} disabled={app.busy}>
            Import
          </Button>
        </div>
      </header>

      {recent.length === 0 && (
        <section className="welcome">
          <Mascot size={64} />
          <div>
            <p className="empty__line">New here? Look around in a finished example first.</p>
            <p className="muted">
              “Last Ride”: a season of ten episodes, with episode 3 on the storyboard.
            </p>
          </div>
          <Button variant="primary" onClick={() => void app.openExample()} disabled={app.busy}>
            Open example project
          </Button>
        </section>
      )}

      <div className="project-grid">
        <button
          type="button"
          className="new-card"
          onClick={() => app.navigate({ screen: "wizard" })}
        >
          <span className="new-card__plus">+</span>
          <strong>New project</strong>
          <span className="muted">Series, short, reel, documentary or movie</span>
        </button>
        {recent.map((item) => {
          const summary = summaries[item.path];
          const ok = summary && !("error" in summary) ? summary : null;
          const error = summary && "error" in summary ? summary.error : null;
          return (
            <article key={item.path} className="project-card" title={item.path}>
              <button
                type="button"
                className="project-card__open"
                disabled={app.busy}
                onClick={() => void app.openProjectPath(item.path)}
              >
                <span
                  className="project-card__cover"
                  style={{ background: ok?.coverColor ?? "var(--card-2)" }}
                >
                  {ok && <span className="badge">{KIND_LABELS[ok.kind]}</span>}
                </span>
                <span className="project-card__body">
                  <strong>{ok?.name ?? item.name}</strong>
                  <span className="muted">{ok?.subtitle ?? (error ? item.path : "Reading…")}</span>
                  <span className={error ? "danger-text" : "accent-text"}>
                    {error ? "Cannot be opened. Moved or deleted?" : (ok?.status ?? " ")}
                  </span>
                </span>
              </button>
              <button
                type="button"
                className="project-card__remove"
                aria-label={`Remove ${item.name} from the list`}
                title="Remove from list"
                onClick={() => void remove(item)}
              >
                ×
              </button>
            </article>
          );
        })}
      </div>
    </main>
  );
}
