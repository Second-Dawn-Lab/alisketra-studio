// Inside a project: the left menu (always visible), the current screen and the side chat.

import { useEffect, useRef } from "react";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { episodeRoute, type ProjectRoute } from "../../app/routes.ts";
import { Mascot } from "../../components/Mascot.tsx";
import { listEpisodes } from "../../data/repo/episodes.ts";
import { currentEpisode } from "../../data/status.ts";
import { hasSeasons, KIND_LABELS } from "../../data/wizard.ts";
import { Bible } from "./Bible.tsx";
import { Cast } from "./Cast.tsx";
import { ChatPanel } from "./ChatPanel.tsx";
import { EpisodePage } from "../episode/EpisodePage.tsx";
import { Places } from "./Places.tsx";
import { SeasonOverview } from "./SeasonOverview.tsx";
import { SeasonStory } from "./SeasonStory.tsx";

export function ProjectShell({ route }: { route: ProjectRoute }) {
  const { project, db, path, navigate, settings } = useProject();
  const { data: episodes } = useQuery(() => listEpisodes(db), [path]);
  const seasons = hasSeasons(project.kind);
  const scroller = useRef<HTMLDivElement>(null);

  // "Episodes" returns to the episode last worked on.
  const lastEpisode = useRef<{ path: string; id: string } | null>(null);
  if (route.screen === "episode") lastEpisode.current = { path, id: route.episodeId };

  const screenKey = `${path} ${route.screen} ${route.screen === "episode" ? `${route.episodeId} ${route.tab}` : ""}`;
  useEffect(() => {
    scroller.current?.scrollTo(0, 0);
  }, [screenKey]);

  const openEpisodes = () => {
    if (!episodes?.length) return navigate({ screen: "season" });
    const remembered = lastEpisode.current?.path === path ? lastEpisode.current.id : null;
    const episode =
      episodes.find((e) => e.id === remembered) ?? currentEpisode(episodes) ?? episodes[0];
    navigate(episodeRoute(episode));
  };

  const item = (label: string, active: boolean, onClick: () => void, count?: number) => (
    <button
      type="button"
      className="sidenav__item"
      aria-current={active ? "page" : undefined}
      onClick={onClick}
    >
      <span>{label}</span>
      {count !== undefined && <span className="sidenav__count">{count}</span>}
    </button>
  );
  const go = (next: ProjectRoute) => () => navigate(next);

  return (
    <div className="shell">
      <nav className="sidenav chrome" aria-label="Project">
        <div className="sidenav__title">{project.name}</div>
        <div className="sidenav__sub">{seasons ? "Season 1" : KIND_LABELS[project.kind]}</div>
        {seasons ? (
          <>
            {item("Season overview", route.screen === "season", go({ screen: "season" }))}
            {item("Season story", route.screen === "season-story", go({ screen: "season-story" }))}
            {item("Episodes", route.screen === "episode", openEpisodes, episodes?.length)}
          </>
        ) : (
          item(
            `Your ${project.kind === "reel" ? "reel" : "short"}`,
            route.screen === "episode",
            openEpisodes,
          )
        )}
        <div className="sidenav__group">LIBRARY</div>
        {item("Cast", route.screen === "cast", go({ screen: "cast" }))}
        {item("Places", route.screen === "places", go({ screen: "places" }))}
        {item("Story bible", route.screen === "bible", go({ screen: "bible" }))}
        <div className="sidenav__foot">
          <Mascot size={26} />
          <span>Everything saves as you go.</span>
        </div>
      </nav>

      <div className="content" ref={scroller}>
        {route.screen === "season" && <SeasonOverview />}
        {route.screen === "season-story" && <SeasonStory />}
        {route.screen === "episode" && <EpisodePage key={route.episodeId} route={route} />}
        {route.screen === "cast" && <Cast />}
        {route.screen === "places" && <Places />}
        {route.screen === "bible" && <Bible />}
      </div>

      {settings.chatOpen && <ChatPanel route={route} />}
    </div>
  );
}
