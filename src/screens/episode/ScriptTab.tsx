// The script: scene cards, each with its narration lines.

import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea, DraftInput, Empty } from "../../components/common.tsx";
import { listPlaces } from "../../data/repo/places.ts";
import {
  addScriptScene,
  deleteScriptScene,
  listScriptScenes,
  moveScriptScene,
  updateScriptScene,
} from "../../data/repo/script.ts";
import type { EpisodeOverview, ScriptScene } from "../../data/types.ts";
import { wordCount } from "../../data/wizard.ts";
import { PlaceSelect } from "./PlaceSelect.tsx";
import { FieldName, Info } from "../../components/Info.tsx";

export function ScriptTab({ episode }: { episode: EpisodeOverview }) {
  const { db, navigate, run, confirm } = useProject();
  const { data: scenes } = useQuery(() => listScriptScenes(db, episode.id), [db, episode.id]);
  const { data: places } = useQuery(() => listPlaces(db), [db]);
  if (!scenes || !places) return null;

  const add = () => void run(() => addScriptScene(db, episode.id));
  const remove = async (scene: ScriptScene, number: number) => {
    const yes = await confirm({
      title: `Delete scene ${number}, “${scene.title}”?`,
      message: "Its narration lines are deleted. The storyboard is not changed.",
      confirmLabel: "Delete scene",
    });
    if (yes) await run(() => deleteScriptScene(db, scene.id));
  };

  if (scenes.length === 0) {
    return (
      <Empty
        line="No script yet. Add your first scene."
        action={
          <Button variant="primary" onClick={add}>
            + Add scene
          </Button>
        }
      />
    );
  }

  const words = scenes.reduce((sum, s) => sum + wordCount(s.lines), 0);

  return (
    <div className="page page--reading">
      <div className="toolbar">
        <span className="muted">
          {scenes.length} {scenes.length === 1 ? "scene" : "scenes"} · {words} saved narration words
        </span>
        <Button onClick={add}>+ Add scene</Button>
        <Button
          variant="primary"
          onClick={() => navigate({ screen: "episode", episodeId: episode.id, tab: "storyboard" })}
        >
          Next: Storyboard →
        </Button>
      </div>

      {scenes.map((scene, i) => (
        <section key={scene.id} className="panel script-scene" data-scene={scene.id}>
          <div className="scene-head">
            <strong>Scene {i + 1}</strong>
            <DraftInput
              className="scene-head__title"
              aria-label={`Title of scene ${i + 1}`}
              saveKey={`script-title:${scene.id}`}
              value={scene.title}
              save={(title) => updateScriptScene(db, scene.id, { title })}
            />
            <Info hint="script.title" />
            <PlaceSelect
              places={places}
              value={scene.placeId}
              onChange={(placeId) => void run(() => updateScriptScene(db, scene.id, { placeId }))}
            />
            <Info hint="script.place" />
            <button
              type="button"
              className="small-button"
              aria-label="Move scene up"
              disabled={i === 0}
              onClick={() => void run(() => moveScriptScene(db, scene.id, i - 1))}
            >
              ↑
            </button>
            <button
              type="button"
              className="small-button"
              aria-label="Move scene down"
              disabled={i === scenes.length - 1}
              onClick={() => void run(() => moveScriptScene(db, scene.id, i + 1))}
            >
              ↓
            </button>
            <button
              type="button"
              className="small-button danger-text"
              onClick={() => void remove(scene, i + 1)}
            >
              Delete
            </button>
          </div>
          <FieldName hint="script.lines">Narration</FieldName>
          <DraftArea
            className="reading"
            aria-label={`Narration lines of scene ${i + 1}`}
            saveKey={`lines:${scene.id}`}
            value={scene.lines}
            save={(lines) => updateScriptScene(db, scene.id, { lines })}
            placeholder="Narration, one line per shot."
            rows={3}
            grow
          />
        </section>
      ))}
      <button type="button" className="add-tile add-tile--wide" onClick={add}>
        + Add scene
      </button>
    </div>
  );
}
