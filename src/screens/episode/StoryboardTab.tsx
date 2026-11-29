// The storyboard: scenes as sections with shot cards. Shots and scenes can be dragged; shot numbers follow the order.
// Keyboard: Enter opens a shot; Space picks it up, arrows move it, Space drops it.

import {
  closestCenter,
  DndContext,
  DragOverlay,
  KeyboardSensor,
  MeasuringStrategy,
  PointerSensor,
  pointerWithin,
  useDroppable,
  useSensor,
  useSensors,
  type CollisionDetection,
  type DragEndEvent,
  type DragOverEvent,
  type DragStartEvent,
} from "@dnd-kit/core";
import {
  rectSortingStrategy,
  SortableContext,
  sortableKeyboardCoordinates,
  useSortable,
  verticalListSortingStrategy,
} from "@dnd-kit/sortable";
import { CSS } from "@dnd-kit/utilities";
import { Button } from "@seconddawn/ui";
import { useEffect, useRef, useState, type CSSProperties } from "react";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftInput, Empty, Picture, SourceBadge } from "../../components/common.tsx";
import { sourcesByPath } from "../../data/repo/images.ts";
import { listActors } from "../../data/repo/actors.ts";
import { listCharacters } from "../../data/repo/characters.ts";
import { listPlaces } from "../../data/repo/places.ts";
import {
  addScene,
  addShot,
  deleteScene,
  listScenes,
  moveScene,
  moveShot,
  shotNumbers,
  updateScene,
} from "../../data/repo/storyboard.ts";
import type { EpisodeOverview, Place, Scene, Shot, ShotStatus } from "../../data/types.ts";
import { moveItem } from "../../data/util.ts";
import { aspectRatio, narrationSeconds } from "../../data/wizard.ts";
import { PlaceSelect } from "./PlaceSelect.tsx";
import { ShotPanel } from "./ShotPanel.tsx";
import { Info } from "../../components/Info.tsx";

export const STATUS_TEXT: Record<ShotStatus, string> = {
  not_made: "Not made",
  ready: "Ready",
  needs_fix: "Needs fix",
};

type DragKind = "scene" | "shot" | "drop";
const kindOf = (data: Record<string, unknown> | undefined) => data?.type as DragKind | undefined;
const dropId = (sceneId: string) => `drop:${sceneId}`;

/** The scene that `id` (a shot, a scene or a scene's drop area) belongs to. */
function sceneOf(scenes: Scene[], id: string): Scene | undefined {
  return scenes.find((s) => s.id === id || dropId(s.id) === id || s.shots.some((x) => x.id === id));
}

const collision: CollisionDetection = (args) => {
  const dragging = kindOf(args.active.data.current);
  const only = (...kinds: DragKind[]) => ({
    ...args,
    droppableContainers: args.droppableContainers.filter((c) =>
      kinds.includes(kindOf(c.data.current)!),
    ),
  });
  if (dragging === "scene") return closestCenter(only("scene"));
  // A shot: what is under the pointer, a card before the area around it. Keyboard moves have no pointer.
  const under = pointerWithin(only("shot", "drop"));
  const card = under.find((c) => !String(c.id).startsWith("drop:"));
  if (card) return [card];
  return under.length ? under : closestCenter(only("shot", "drop"));
};

export function StoryboardTab({ episode, shotId }: { episode: EpisodeOverview; shotId?: string }) {
  const { project, db, library, workspace, navigate, run, confirm } = useProject();
  const { data: stored, reload } = useQuery(() => listScenes(db, episode.id), [db, episode.id]);
  const { data: places } = useQuery(() => listPlaces(db), [db]);
  const { data: characters } = useQuery(() => listCharacters(db), [db]);
  const { data: actors } = useQuery(() => listActors(library.db), [library]);
  // The board as it looks while dragging, and after a drop until it has been saved.
  const [dragged, setDragged] = useState<Scene[] | null>(null);
  const [active, setActive] = useState<{ id: string; kind: DragKind } | null>(null);
  // Just after a shot changes scene the layout shifts under the pointer; one frame passes before it may move again.
  const crossed = useRef(false);

  useEffect(() => {
    const frame = requestAnimationFrame(() => (crossed.current = false));
    return () => cancelAnimationFrame(frame);
  }, [dragged]);

  const sensors = useSensors(
    useSensor(PointerSensor, { activationConstraint: { distance: 6 } }),
    useSensor(KeyboardSensor, {
      coordinateGetter: sortableKeyboardCoordinates,
      keyboardCodes: { start: ["Space"], cancel: ["Escape"], end: ["Space", "Enter"] },
    }),
  );

  if (!stored || !places || !characters || !actors) return null;
  const scenes = dragged ?? stored;
  const numbers = shotNumbers(scenes);
  const shots = scenes.flatMap((s) => s.shots);
  const selected = shots.find((s) => s.id === shotId);
  const selectedScene = selected && sceneOf(scenes, selected.id);

  const select = (id?: string) =>
    navigate({ screen: "episode", episodeId: episode.id, tab: "storyboard", shotId: id });

  const newScene = () => void run(() => addScene(db, episode.id));
  const newShot = async (sceneId: string) => {
    const id = await run(() => addShot(db, sceneId));
    if (id) select(id);
  };

  /** Shows `next` at once and keeps showing it until the stored board has caught up. */
  const apply = async (next: Scene[], change: () => Promise<unknown>) => {
    setDragged(next);
    await run(change);
    await reload();
    setDragged(null);
  };

  const sceneMove = (id: string, to: number) => {
    const from = scenes.findIndex((s) => s.id === id);
    if (to < 0 || to >= scenes.length || from === to) return;
    void apply(moveItem(scenes, from, to), () => moveScene(db, id, to));
  };

  const removeScene = async (scene: Scene, number: number) => {
    const count = scene.shots.length;
    const yes = await confirm({
      title: `Delete scene ${number}, “${scene.title}”?`,
      message:
        count === 0
          ? "The scene has no shots."
          : `${count === 1 ? "Its shot and picture" : `Its ${count} shots and their pictures`} are deleted too. This cannot be undone.`,
      confirmLabel: "Delete scene",
    });
    if (yes) await run(() => deleteScene(workspace, scene.id));
  };

  const dragStart = ({ active: item }: DragStartEvent) => {
    setActive({ id: String(item.id), kind: kindOf(item.data.current)! });
    setDragged(stored);
  };

  /** A shot dragged over another scene moves there right away, so that the other cards make room. */
  const dragOver = ({ active: item, over }: DragOverEvent) => {
    if (!over || kindOf(item.data.current) !== "shot" || crossed.current) return;
    setDragged((current) => {
      const board = current ?? stored;
      const id = String(item.id);
      const from = sceneOf(board, id);
      const to = sceneOf(board, String(over.id));
      if (!from || !to || from.id === to.id) return current;
      const shot = from.shots.find((s) => s.id === id)!;
      const at = to.shots.findIndex((s) => s.id === over.id);
      crossed.current = true;
      return board.map((scene) => {
        if (scene.id === from.id)
          return { ...scene, shots: scene.shots.filter((s) => s.id !== id) };
        if (scene.id !== to.id) return scene;
        const next = scene.shots.slice();
        next.splice(at < 0 ? next.length : at, 0, { ...shot, sceneId: scene.id });
        return { ...scene, shots: next };
      });
    });
  };

  const dragCancel = () => {
    setActive(null);
    setDragged(null);
  };

  const dragEnd = ({ active: item, over }: DragEndEvent) => {
    const id = String(item.id);
    setActive(null);
    if (!over) return setDragged(null);

    if (kindOf(item.data.current) === "scene") {
      const target = sceneOf(scenes, String(over.id));
      setDragged(null);
      if (target) sceneMove(id, scenes.indexOf(target));
      return;
    }

    let scene = sceneOf(scenes, id);
    if (!scene) return setDragged(null);
    let index = scene.shots.findIndex((s) => s.id === id);
    let board = scenes;
    const overIndex = scene.shots.findIndex((s) => s.id === over.id);
    if (overIndex >= 0 && overIndex !== index) {
      const reordered = moveItem(scene.shots, index, overIndex);
      board = scenes.map((s) => (s.id === scene!.id ? { ...s, shots: reordered } : s));
      scene = { ...scene, shots: reordered };
      index = overIndex;
    }
    const before = sceneOf(stored, id)!;
    if (before.id === scene.id && before.shots.findIndex((s) => s.id === id) === index)
      return setDragged(null);
    const sceneId = scene.id;
    void apply(board, () => moveShot(db, id, sceneId, index));
  };

  const empty = shots.filter((s) => s.status === "not_made");
  const broken = shots.filter((s) => s.status === "needs_fix");
  const seconds = narrationSeconds(shots.map((s) => s.narrationLine));
  const frame = { "--frame": aspectRatio(project.platform) } as CSSProperties;
  const activeShot = active?.kind === "shot" ? shots.find((s) => s.id === active.id) : undefined;
  const activeScene = active?.kind === "scene" ? scenes.find((s) => s.id === active.id) : undefined;

  if (scenes.length === 0) {
    return (
      <Empty
        line="No shots yet. Add your first one."
        action={
          <Button
            variant="primary"
            onClick={() =>
              void run(async () => {
                const sceneId = await addScene(db, episode.id);
                return addShot(db, sceneId);
              }).then((id) => id && select(id))
            }
          >
            + Add scene
          </Button>
        }
      />
    );
  }

  return (
    <div
      className={`storyboard storyboard--${project.platform === "youtube" ? "wide" : "tall"}`}
      style={frame}
    >
      <div className="storyboard__board">
        <div className="toolbar">
          <span className="muted">
            {scenes.length} {scenes.length === 1 ? "scene" : "scenes"} · {shots.length}{" "}
            {shots.length === 1 ? "shot" : "shots"}
            {shots.length > 0 && ` · about ${seconds} s`}
          </span>
          <Button onClick={newScene}>+ Add scene</Button>
          {/* One next step. With a shot open, the panel holds it. */}
          {!selected &&
            (empty.length > 0 ? (
              <Button variant="primary" onClick={() => select(empty[0].id)}>
                Fill empty shots ({empty.length})
              </Button>
            ) : broken.length > 0 ? (
              <Button variant="primary" onClick={() => select(broken[0].id)}>
                Review shots to fix ({broken.length})
              </Button>
            ) : (
              shots.length > 0 && (
                <Button
                  variant="primary"
                  onClick={() =>
                    navigate({ screen: "episode", episodeId: episode.id, tab: "voice" })
                  }
                >
                  Next: Voice →
                </Button>
              )
            ))}
        </div>

        <DndContext
          sensors={sensors}
          collisionDetection={collision}
          measuring={{ droppable: { strategy: MeasuringStrategy.Always } }}
          onDragStart={dragStart}
          onDragOver={dragOver}
          onDragEnd={dragEnd}
          onDragCancel={dragCancel}
        >
          <SortableContext items={scenes.map((s) => s.id)} strategy={verticalListSortingStrategy}>
            {scenes.map((scene, i) => (
              <SceneSection
                key={scene.id}
                scene={scene}
                number={i + 1}
                last={i === scenes.length - 1}
                places={places}
                numbers={numbers}
                selectedId={selected?.id}
                onSelect={select}
                onAddShot={() => void newShot(scene.id)}
                onRename={(title) => updateScene(db, scene.id, { title })}
                onPlace={(placeId) => void run(() => updateScene(db, scene.id, { placeId }))}
                onMove={(to) => sceneMove(scene.id, to)}
                onDelete={() => void removeScene(scene, i + 1)}
              />
            ))}
          </SortableContext>
          <DragOverlay>
            {activeShot && (
              <div className="shot-card shot-card--overlay">
                <ShotFace shot={activeShot} number={numbers.get(activeShot.id)!} />
              </div>
            )}
            {activeScene && <div className="scene-overlay">{activeScene.title}</div>}
          </DragOverlay>
        </DndContext>

        <button type="button" className="add-tile add-tile--wide" onClick={newScene}>
          + Add scene
        </button>
      </div>

      {selected && selectedScene && (
        <ShotPanel
          key={selected.id}
          shot={selected}
          number={numbers.get(selected.id)!}
          scene={selectedScene}
          scenes={scenes}
          places={places}
          characters={characters}
          actors={actors}
          onSelect={select}
        />
      )}
    </div>
  );
}

function SceneSection(props: {
  scene: Scene;
  number: number;
  last: boolean;
  places: Place[];
  numbers: Map<string, number>;
  selectedId?: string;
  onSelect: (id: string) => void;
  onAddShot: () => void;
  onRename: (title: string) => Promise<unknown>;
  onPlace: (id: string | null) => void;
  onMove: (to: number) => void;
  onDelete: () => void;
}) {
  const { scene, number } = props;
  const sortable = useSortable({ id: scene.id, data: { type: "scene" } });
  const drop = useDroppable({ id: dropId(scene.id), data: { type: "drop" } });

  return (
    <section
      ref={sortable.setNodeRef}
      className={`scene${sortable.isDragging ? " is-dragging" : ""}`}
      style={{
        transform: CSS.Translate.toString(sortable.transform),
        transition: sortable.transition,
      }}
      data-scene={scene.id}
    >
      <div className="scene-head">
        <button
          type="button"
          ref={sortable.setActivatorNodeRef}
          className="grip"
          aria-label={`Drag scene ${number}`}
          title="Drag to reorder"
          {...sortable.attributes}
          {...sortable.listeners}
        >
          ⠿
        </button>
        <strong>Scene {number}</strong>
        <DraftInput
          className="scene-head__title"
          aria-label={`Title of scene ${number}`}
          saveKey={`scene-title:${scene.id}`}
          value={scene.title}
          save={props.onRename}
        />
        <Info hint="scene.title" />
        <PlaceSelect places={props.places} value={scene.placeId} onChange={props.onPlace} />
        <Info hint="scene.place" />
        <span className="muted scene-head__count">
          {scene.shots.length} {scene.shots.length === 1 ? "shot" : "shots"}
        </span>
        <button
          type="button"
          className="small-button"
          aria-label="Move scene up"
          disabled={number === 1}
          onClick={() => props.onMove(number - 2)}
        >
          ↑
        </button>
        <button
          type="button"
          className="small-button"
          aria-label="Move scene down"
          disabled={props.last}
          onClick={() => props.onMove(number)}
        >
          ↓
        </button>
        <button type="button" className="small-button danger-text" onClick={props.onDelete}>
          Delete scene
        </button>
      </div>
      <SortableContext items={scene.shots.map((s) => s.id)} strategy={rectSortingStrategy}>
        <div ref={drop.setNodeRef} className={`shot-grid${drop.isOver ? " is-over" : ""}`}>
          {scene.shots.map((shot) => (
            <ShotCard
              key={shot.id}
              shot={shot}
              number={props.numbers.get(shot.id)!}
              selected={shot.id === props.selectedId}
              onSelect={() => props.onSelect(shot.id)}
            />
          ))}
          <button type="button" className="add-shot" onClick={props.onAddShot}>
            <span>+ Add shot</span>
            {scene.shots.length === 0 && <small>No shots in this scene yet.</small>}
          </button>
        </div>
      </SortableContext>
    </section>
  );
}

function ShotCard(props: { shot: Shot; number: number; selected: boolean; onSelect: () => void }) {
  const { shot } = props;
  const { attributes, listeners, setNodeRef, transform, transition, isDragging } = useSortable({
    id: shot.id,
    data: { type: "shot" },
  });
  return (
    <button
      type="button"
      ref={setNodeRef}
      className={`shot-card${isDragging ? " is-dragging" : ""}`}
      style={{ transform: CSS.Translate.toString(transform), transition }}
      {...attributes}
      {...listeners}
      aria-pressed={props.selected}
      data-shot={shot.id}
      onClick={props.onSelect}
      onKeyDown={(e) => {
        // Enter opens (the button's own click); every other key belongs to dragging.
        if (e.key !== "Enter") listeners?.onKeyDown?.(e);
      }}
    >
      <ShotFace shot={shot} number={props.number} />
    </button>
  );
}

function ShotFace({ shot, number }: { shot: Shot; number: number }) {
  const { path, db } = useProject();
  const { data: source } = useQuery(() => sourcesByPath(db), [db]);
  return (
    <>
      <span className="frame">
        {shot.imagePath ? <Picture root={path} path={shot.imagePath} alt="" /> : <span>Empty</span>}
        {shot.imagePath && source && <SourceBadge text={source(shot.imagePath)} />}
      </span>
      <span className="shot-card__text">
        <strong>
          Shot {number} · {shot.camera}
        </strong>
        <span className={`status status--${shot.status}`}>{STATUS_TEXT[shot.status]}</span>
      </span>
    </>
  );
}
