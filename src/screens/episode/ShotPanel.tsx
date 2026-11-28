// The selected shot: big preview, narration, who and where, and what can be done with it.

import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useProject } from "../../app/context.ts";
import { DraftArea, Picture } from "../../components/common.tsx";
import { imageEngineFor, type ShotImageResult } from "../../data/engines/image.ts";
import {
  deleteShot,
  duplicateShot,
  moveShot,
  setShotCharacter,
  stepShot,
  updateScene,
  updateShot,
  uploadShotImage,
} from "../../data/repo/storyboard.ts";
import {
  CAMERAS,
  type Actor,
  type Character,
  type Place,
  type Scene,
  type Shot,
} from "../../data/types.ts";
import { pickImage } from "../../platform/tauri.ts";
import { PlaceSelect } from "./PlaceSelect.tsx";
import { STATUS_TEXT } from "./StoryboardTab.tsx";

export function ShotPanel(props: {
  shot: Shot;
  number: number;
  scene: Scene;
  scenes: Scene[];
  places: Place[];
  characters: Character[];
  actors: Actor[];
  onSelect: (id?: string) => void;
}) {
  const { shot, number, scene, scenes } = props;
  const { db, workspace, path, settings, navigate, run, confirm, toast } = useProject();
  const [notice, setNotice] = useState<string | null>(null);
  const first = scenes.flatMap((s) => s.shots)[0]?.id === shot.id;
  const last = scenes.flatMap((s) => s.shots).at(-1)?.id === shot.id;
  const cameras: string[] = CAMERAS.includes(shot.camera as (typeof CAMERAS)[number])
    ? [...CAMERAS]
    : [shot.camera, ...CAMERAS];

  const askEngine = async (what: "generate" | "fix") => {
    const engine = imageEngineFor(settings.artist);
    const place = props.places.find((p) => p.id === scene.placeId) ?? null;
    const request = { shot, place, references: place?.images.map((i) => i.path) ?? [] };
    const result: ShotImageResult =
      what === "generate" ? await engine.generate(request) : await engine.fix(request, "");
    if (!result.ok) {
      setNotice(result.message);
      toast(result.message, {
        label: "Open Settings",
        run: () => navigate({ screen: "settings" }),
      });
    }
  };

  const upload = async () => {
    const file = await pickImage(`Picture for shot ${number}`);
    if (!file) return;
    setNotice(null);
    await run(() => uploadShotImage(workspace, shot.id, file));
  };

  const duplicate = async () => {
    const copy = await run(() => duplicateShot(db, shot.id));
    if (copy) props.onSelect(copy);
  };

  const remove = async () => {
    const yes = await confirm({
      title: `Delete shot ${number}?`,
      message: "The shot, its narration line and its picture are deleted. This cannot be undone.",
      confirmLabel: "Delete shot",
    });
    if (!yes) return;
    props.onSelect(undefined);
    await run(() => deleteShot(workspace, shot.id));
  };

  return (
    <aside className="shot-panel" aria-label={`Shot ${number}`}>
      <div className="shot-panel__head">
        <h2>Shot {number}</h2>
        <select
          className="dw-select dw-select--small"
          aria-label="Camera"
          value={shot.camera}
          onChange={(e) => {
            const camera = e.target.value;
            void run(() => updateShot(db, shot.id, { camera }));
          }}
        >
          {cameras.map((c) => (
            <option key={c} value={c}>
              {c}
            </option>
          ))}
        </select>
        <button
          type="button"
          className="icon-button"
          aria-label="Close"
          onClick={() => props.onSelect(undefined)}
        >
          ×
        </button>
      </div>

      <div className="frame frame--large">
        {shot.imagePath ? (
          <Picture root={path} path={shot.imagePath} alt={`Shot ${number}`} />
        ) : (
          <span>Empty: upload a picture</span>
        )}
      </div>

      <div className="row row--between">
        <span className={`status status--${shot.status}`}>{STATUS_TEXT[shot.status]}</span>
        {shot.imagePath && (
          <button
            type="button"
            className="link-button"
            onClick={() => {
              const status = shot.status === "needs_fix" ? "ready" : "needs_fix";
              void run(() => updateShot(db, shot.id, { status }));
            }}
          >
            {shot.status === "needs_fix" ? "Mark as ready" : "Mark as needs fix"}
          </button>
        )}
      </div>

      <label className="field">
        <span className="field__label">Narration line</span>
        <DraftArea
          className="reading narration"
          saveKey={`narration:${shot.id}`}
          value={shot.narrationLine}
          save={(narrationLine) => updateShot(db, shot.id, { narrationLine })}
          placeholder="What is said while this picture shows?"
          rows={2}
          grow
        />
      </label>

      <div className="field">
        <span className="field__label">In this shot</span>
        <div className="chips">
          {props.characters.length === 0 && (
            <button
              type="button"
              className="link-button"
              onClick={() => navigate({ screen: "cast" })}
            >
              Add characters in Cast
            </button>
          )}
          {props.characters.map((c) => {
            const present = shot.characterIds.includes(c.id);
            const actor = props.actors.find((a) => a.id === c.actorId);
            return (
              <button
                key={c.id}
                type="button"
                className="toggle-chip"
                aria-pressed={present}
                title={present ? "Remove from this shot" : "Add to this shot"}
                onClick={() => void run(() => setShotCharacter(db, shot.id, c.id, !present))}
              >
                {present ? "✓ " : "+ "}
                {c.name}
                {actor && ` · ${actor.name}`}
              </button>
            );
          })}
        </div>
      </div>

      <div className="field">
        <span className="field__label">Place (for the whole scene)</span>
        <PlaceSelect
          places={props.places}
          value={scene.placeId}
          onChange={(placeId) => void run(() => updateScene(db, scene.id, { placeId }))}
        />
      </div>

      <div className="row">
        <Button onClick={() => void askEngine("generate")}>Generate</Button>
        <Button onClick={() => void askEngine("fix")}>Fix</Button>
        <Button variant="primary" onClick={() => void upload()}>
          Upload
        </Button>
      </div>
      {notice && (
        <p className="notice" role="status">
          {notice}
        </p>
      )}

      <div className="shot-panel__tools">
        <div className="row">
          <button
            type="button"
            className="small-button"
            disabled={first && scene.id === scenes[0].id}
            onClick={() => void run(() => stepShot(db, shot.id, -1))}
          >
            ← Move
          </button>
          <button
            type="button"
            className="small-button"
            disabled={last && scene.id === scenes.at(-1)!.id}
            onClick={() => void run(() => stepShot(db, shot.id, 1))}
          >
            Move →
          </button>
          {scenes.length > 1 && (
            <select
              className="dw-select dw-select--small"
              aria-label="Move to scene"
              value=""
              onChange={(e) => {
                const target = scenes.find((s) => s.id === e.target.value);
                if (target) void run(() => moveShot(db, shot.id, target.id, target.shots.length));
              }}
            >
              <option value="">Move to scene…</option>
              {scenes.map(
                (s, i) =>
                  s.id !== scene.id && (
                    <option key={s.id} value={s.id}>
                      Scene {i + 1} · {s.title}
                    </option>
                  ),
              )}
            </select>
          )}
        </div>
        <div className="row">
          <button type="button" className="small-button" onClick={() => void duplicate()}>
            Duplicate
          </button>
          <button type="button" className="small-button danger-text" onClick={() => void remove()}>
            Delete shot
          </button>
        </div>
      </div>
    </aside>
  );
}
