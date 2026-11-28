import {
  closestCenter,
  DndContext,
  KeyboardSensor,
  PointerSensor,
  useSensor,
  useSensors,
} from "@dnd-kit/core";
import type { DragEndEvent } from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { episodeRoute } from "../../app/routes.ts";
import { Empty } from "../../components/common.tsx";
import {
  addEpisode,
  deleteEpisode,
  getSeason,
  listEpisodes,
  moveEpisode,
} from "../../data/repo/episodes.ts";
import { currentEpisode, progressPercent, statusLabel } from "../../data/status.ts";
import type { EpisodeOverview } from "../../data/types.ts";
import { moveItem } from "../../data/util.ts";
import { PLATFORM_LABELS } from "../../data/wizard.ts";

export const episodeCode = (index: number) => `EP ${String(index + 1).padStart(2, "0")}`;

export function SeasonOverview() {
  const { project, db, workspace, navigate, run, confirm } = useProject();
  const { data: episodes, reload } = useQuery(() => listEpisodes(db), [db]);
  const { data: season } = useQuery(() => getSeason(db), [db]);
  // The order just dropped, shown until it has been saved.
  const [dropped, setDropped] = useState<EpisodeOverview[] | null>(null);
  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  if (!episodes) return null;
  const list = dropped ?? episodes;
  const done = list.filter((e) => e.status === "done").length;
  const next = currentEpisode(list);

  const move = async (id: string, to: number) => {
    const from = list.findIndex((e) => e.id === id);
    if (to < 0 || to >= list.length || from === to) return;
    setDropped(moveItem(list, from, to));
    await run(() => moveEpisode(db, id, to));
    await reload();
    setDropped(null);
  };

  const dragEnd = ({ active, over }: DragEndEvent) => {
    if (over)
      void move(
        String(active.id),
        list.findIndex((e) => e.id === over.id),
      );
  };

  const remove = async (episode: EpisodeOverview, index: number) => {
    const yes = await confirm({
      title: `Delete episode ${index + 1}, “${episode.title}”?`,
      message: "Its story, script and storyboard are deleted with it. This cannot be undone.",
      confirmLabel: "Delete episode",
    });
    if (yes) await run(() => deleteEpisode(workspace, episode.id));
  };

  const add = () => void run(() => addEpisode(db));
  const excerpt = season?.story.trim().split(/\n\s*\n/)[0] ?? "";

  return (
    <div className="page">
      <header className="page-header">
        <div>
          <h1>{project.name}</h1>
          <p className="muted">
            Season 1 · {list.length} {list.length === 1 ? "episode" : "episodes"} ·{" "}
            {project.targetMinutes} min each · {PLATFORM_LABELS[project.platform]}
          </p>
        </div>
        <div className="page-header__actions">
          {next && (
            <Button variant="primary" onClick={() => navigate(episodeRoute(next))}>
              Continue episode {list.indexOf(next) + 1}
            </Button>
          )}
        </div>
      </header>

      <section className="panel story-card">
        <div className="story-card__text">
          <h2>Season story</h2>
          <p className={excerpt ? "excerpt" : "muted"}>
            {excerpt || "No season story yet. Write the big picture that connects the episodes."}
          </p>
          <Button onClick={() => navigate({ screen: "season-story" })}>Open season story</Button>
        </div>
        <div className="story-card__progress">
          <strong>
            {done} / {list.length}
          </strong>
          <span className="muted">episodes done</span>
        </div>
      </section>

      <h2>Episodes</h2>
      {list.length === 0 ? (
        <Empty
          line="No episodes yet. Add your first one."
          action={
            <Button variant="primary" onClick={add}>
              Add episode
            </Button>
          }
        />
      ) : (
        <DndContext sensors={sensors} collisionDetection={closestCenter} onDragEnd={dragEnd}>
          <SortableContext items={list.map((e) => e.id)} strategy={rectSortingStrategy}>
            <div className="episode-grid">
              {list.map((episode, index) => (
                <EpisodeCard
                  key={episode.id}
                  episode={episode}
                  index={index}
                  last={index === list.length - 1}
                  onOpen={() => navigate(episodeRoute(episode))}
                  onMove={(to) => void move(episode.id, to)}
                  onDelete={() => void remove(episode, index)}
                />
              ))}
              <button type="button" className="add-tile" onClick={add}>
                + Add episode
              </button>
            </div>
          </SortableContext>
        </DndContext>
      )}
    </div>
  );
}

function EpisodeCard(props: {
  episode: EpisodeOverview;
  index: number;
  last: boolean;
  onOpen: () => void;
  onMove: (to: number) => void;
  onDelete: () => void;
}) {
  const { episode, index } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: episode.id,
  });
  const percent = progressPercent(episode);

  return (
    <article
      ref={setNodeRef}
      className={`episode-card episode-card--${episode.status}${isDragging ? " is-dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
    >
      <button
        type="button"
        className="episode-card__open"
        {...attributes}
        {...listeners}
        onClick={props.onOpen}
        onKeyDown={(e) => {
          // Enter opens, Space picks the card up to move it.
          if (e.key !== "Enter") listeners?.onKeyDown?.(e);
        }}
      >
        <span className="episode-card__code">{episodeCode(index)}</span>
        <span className="episode-card__body">
          <strong>{episode.title}</strong>
          <span className="episode-card__status">{statusLabel(episode)}</span>
          <span className="bar" role="progressbar" aria-label="Progress" aria-valuenow={percent}>
            <span style={{ width: `${percent}%` }} />
          </span>
        </span>
      </button>
      <div className="episode-card__tools">
        <button
          type="button"
          aria-label="Move earlier"
          title="Move earlier"
          disabled={index === 0}
          onClick={() => props.onMove(index - 1)}
        >
          ←
        </button>
        <button
          type="button"
          aria-label="Move later"
          title="Move later"
          disabled={props.last}
          onClick={() => props.onMove(index + 1)}
        >
          →
        </button>
        <button type="button" className="danger-text" onClick={props.onDelete}>
          Delete
        </button>
      </div>
    </article>
  );
}
