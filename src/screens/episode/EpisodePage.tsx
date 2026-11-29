// One episode: title, tabs across the top, and previous / next.

import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { episodeRoute, type ProjectRoute } from "../../app/routes.ts";
import { DraftInput, Empty } from "../../components/common.tsx";
import { listEpisodes, setDone, updateEpisode } from "../../data/repo/episodes.ts";
import { EPISODE_TABS, tabDone } from "../../data/status.ts";
import { hasSeasons } from "../../data/wizard.ts";
import { Placeholder } from "./Placeholders.tsx";
import { ScriptTab } from "./ScriptTab.tsx";
import { StoryboardTab } from "./StoryboardTab.tsx";
import { StoryTab } from "./StoryTab.tsx";
import { Info } from "../../components/Info.tsx";

export type EpisodeRoute = Extract<ProjectRoute, { screen: "episode" }>;

export function EpisodePage({ route }: { route: EpisodeRoute }) {
  const { project, db, navigate, run } = useProject();
  const { data: episodes } = useQuery(() => listEpisodes(db), [db]);
  if (!episodes) return null;
  const index = episodes.findIndex((e) => e.id === route.episodeId);
  const episode = episodes[index];
  if (!episode) {
    return (
      <Empty
        line="This episode no longer exists."
        action={
          <Button variant="primary" onClick={() => navigate({ screen: "season" })}>
            Back to the episodes
          </Button>
        }
      />
    );
  }
  const seasons = hasSeasons(project.kind);
  const done = episode.status === "done";
  // Previous and next keep the tab, so a stage can be worked through episode by episode.
  const goTo = (i: number) => navigate(episodeRoute(episodes[i], route.tab));

  return (
    <div className="episode">
      <header className="episode__head chrome">
        <div className="episode__title-row">
          <label className="episode__title">
            {seasons && <span>Episode {index + 1}:</span>}
            <DraftInput
              aria-label="Episode title"
              saveKey={`episode-title:${episode.id}`}
              value={episode.title}
              save={(title) => updateEpisode(db, episode.id, { title })}
            />
          </label>
          <Info hint="episode.title" />
          <Button onClick={() => void run(() => setDone(db, episode.id, !done))}>
            {done ? "Reopen" : "Mark as done"}
          </Button>
          {seasons && (
            <>
              <Button disabled={index === 0} onClick={() => goTo(index - 1)}>
                ← Previous
              </Button>
              <Button disabled={index === episodes.length - 1} onClick={() => goTo(index + 1)}>
                Next episode →
              </Button>
            </>
          )}
        </div>
        <div className="tabs" role="tablist">
          {EPISODE_TABS.map((tab) => (
            <button
              key={tab.id}
              type="button"
              role="tab"
              aria-selected={route.tab === tab.id}
              className="tab"
              onClick={() => navigate({ screen: "episode", episodeId: episode.id, tab: tab.id })}
            >
              {tab.label}
              {tabDone(tab.id, episode) && (
                <span className="tab__done" aria-label="done">
                  ✓
                </span>
              )}
            </button>
          ))}
        </div>
      </header>

      <div className="episode__body" role="tabpanel">
        {route.tab === "story" && <StoryTab episode={episode} />}
        {route.tab === "script" && <ScriptTab episode={episode} />}
        {route.tab === "storyboard" && <StoryboardTab episode={episode} shotId={route.shotId} />}
        {(route.tab === "voice" || route.tab === "preview") && (
          <Placeholder tab={route.tab} episodeId={episode.id} />
        )}
      </div>
    </div>
  );
}
