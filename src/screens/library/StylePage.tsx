// One style. A preset is read-only and can be copied; a style of the user's own is described, tested on a style board
// and saved. Saving keeps a version: projects and actors that use an earlier one keep it until asked to update.

import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useLibrary } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea, DraftInput, Empty, PageHeader } from "../../components/common.tsx";
import { DrawButton, useDraw, useDrawChoice } from "../../components/Draw.tsx";
import {
  EndedNotes,
  PendingCards,
  PictureCard,
  TextButton,
  useSlotJobs,
  Zoomable,
} from "../../components/PictureCard.tsx";
import { FieldName, Info } from "../../components/Info.tsx";
import { RedoDialog } from "../../components/Redo.tsx";
import { StyleBoard } from "../../components/StylePicker.tsx";
import {
  chooseStatements,
  listCandidates,
  removeCandidate,
  settleStatements,
  uploadCandidate,
  type Candidate,
} from "../../data/repo/images.ts";
import {
  addStyleReference,
  copyPreset,
  deleteStyle,
  getStyle,
  presetSnapshot,
  saveStyleVersion,
  STYLE_REFERENCE_LIMIT,
  styleOwner,
  updateStyle,
  type LibraryStyle,
  type StyleFields,
} from "../../data/repo/styles.ts";
import { lineage, lineageLabel } from "../../data/redo.ts";
import { styleBoardJobs, styleRedoJobs, styleSceneJobs } from "../../data/services/generate.ts";
import { findPreset, type PresetStyle } from "../../data/styles/presets.ts";
import { pickImage } from "../../platform/tauri.ts";

export function StylePage({ styleId }: { styleId: string }) {
  const preset = findPreset(styleId);
  return preset ? <Preset preset={preset} /> : <OwnStyle styleId={styleId} />;
}

function BackButton() {
  const { navigate } = useLibrary();
  return <Button onClick={() => navigate({ screen: "styles" })}>← Styles</Button>;
}

function Preset({ preset }: { preset: PresetStyle }) {
  const { library, navigate, run } = useLibrary();
  const use = async () => {
    const styleId = await run(() => copyPreset(library.db, preset.id));
    if (styleId) navigate({ screen: "style", styleId });
  };
  return (
    <div className="page page--reading">
      <PageHeader title={preset.name} hint="A built-in style. Use it to get a copy you can change.">
        <BackButton />
        <Button variant="primary" onClick={() => void use()}>
          Use this style
        </Button>
      </PageHeader>
      <StyleBoard root={library.root} style={presetSnapshot(preset)} />
      <div className="panel style-form">
        <p>{preset.description}</p>
        <dl className="facts">
          <dt>Style prompt</dt>
          <dd>{preset.prompt}</dd>
          <dt>Mood</dt>
          <dd>{preset.mood}</dd>
          <dt>Palette</dt>
          <dd>{preset.palette}</dd>
        </dl>
      </div>
    </div>
  );
}

/** What a new version of a board was made with. */
function Version({ picture }: { picture: Candidate }) {
  const label = lineageLabel(lineage(picture));
  return label ? <span className="muted">New version · {label}</span> : null;
}

function OwnStyle({ styleId }: { styleId: string }) {
  const { library } = useLibrary();
  const { data } = useQuery(async () => {
    const style = await getStyle(library.db, styleId);
    const pictures = await listCandidates(library.db, styleOwner(styleId));
    return { style, pictures };
  }, [library, styleId]);
  if (!data) return null;
  if (!data.style) return <Empty line="This style no longer exists." action={<BackButton />} />;
  return <Editor style={data.style} pictures={data.pictures} />;
}

function Editor({ style, pictures }: { style: LibraryStyle; pictures: Candidate[] }) {
  const { library, navigate, run, confirm, toast } = useLibrary();
  const { draw, asking } = useDraw();
  const [choice, setChoice] = useDrawChoice();
  const [sceneChoice, setSceneChoice] = useDrawChoice();
  const [scene, setScene] = useState("");
  const [redoing, setRedoing] = useState<Candidate | null>(null);
  const boardJobs = useSlotJobs(style.id, "board");
  const owner = styleOwner(style.id);

  const references = pictures.filter((p) => p.slot === "reference");
  const boards = pictures.filter((p) => p.slot === "board");
  const board = boards.find((p) => p.chosen) ?? null;
  const fresh = boards.filter((p) => !p.chosen && lineage(p).fresh).at(-1);
  const earlier = boards.filter((p) => p !== board && p !== fresh);
  const useBoard = (picture: Candidate) =>
    void run(() =>
      library.db.batch([
        ...chooseStatements(owner, "board", picture.candidateId),
        ...settleStatements(picture),
      ]),
    );
  const scenes = pictures.filter((p) => p.slot === "scene");

  const field = (name: keyof StyleFields) => ({
    saveKey: `style:${style.id}:${name}`,
    value: style[name],
    save: (value: string) => updateStyle(library.db, style.id, { [name]: value }),
  });

  const blocked = asking ? "Preparing…" : !style.prompt.trim() ? "Describe the style first." : null;

  const upload = async (slot: "board" | "scene") => {
    const file = await pickImage(`A picture in the style “${style.name}”`);
    if (file) {
      await run(() => uploadCandidate(library, owner, file, { slot, chosen: slot === "board" }));
    }
  };

  const addReference = async () => {
    const yes = await confirm({
      title: "Only pictures without people",
      message:
        "Pick a town, a room, a landscape or an object that shows the style. People come from your actors: a person in a reference can turn up in the pictures. Does your picture show nobody?",
      confirmLabel: "Choose picture…",
      tone: "primary",
    });
    if (!yes) return;
    const file = await pickImage("A picture that shows the style, without people");
    if (file) await run(() => addStyleReference(library, style.id, file));
  };

  const removePicture = async (picture: Candidate) => {
    const yes = await confirm({
      title: "Delete this picture?",
      message: "It is removed from the style. Saved versions keep their pictures.",
      confirmLabel: "Delete picture",
    });
    if (yes) await run(() => removeCandidate(library, picture.candidateId));
  };

  const save = async () => {
    const version = await run(() => saveStyleVersion(library.db, style.id));
    if (version) toast(`Saved as version ${version}`);
  };

  const remove = async () => {
    const yes = await confirm({
      title: `Delete style “${style.name}”?`,
      message: "It is removed from your library. Projects and actors that use it keep their copy.",
      confirmLabel: "Delete style",
    });
    if (!yes) return;
    navigate({ screen: "styles" });
    await run(() => deleteStyle(library, style.id));
  };

  return (
    <div className="page">
      <header className="page-header">
        <div className="actor-page__name">
          <div className="row">
            <DraftInput
              {...field("name")}
              className="title-input title-input--large"
              aria-label="Style name"
            />
            <Info hint="style.name" />
          </div>
          <p className="row">
            <span className={style.changed ? "badge" : "badge badge--locked"} role="status">
              {style.version === 0
                ? "Not saved yet"
                : style.changed
                  ? `Changes since version ${style.version}`
                  : `Saved · version ${style.version}`}
            </span>
            {style.changed && style.version > 0 && (
              <span className="muted">
                Projects and actors keep their version until you update them.
              </span>
            )}
          </p>
        </div>
        <div className="page-header__actions">
          <BackButton />
          <Button
            variant="primary"
            disabled={!style.changed || !style.prompt.trim() || !style.name.trim()}
            onClick={() => void save()}
          >
            Save
          </Button>
        </div>
      </header>

      <div className="panel style-form">
        <div className="field">
          <FieldName hint="style.prompt">Style prompt</FieldName>
          <DraftArea
            {...field("prompt")}
            aria-label="Style prompt"
            className="reading"
            rows={3}
            grow
            placeholder="Friendly 2D doodle cartoon, bold clean outlines, flat colours, simple faces"
          />
        </div>
        <div className="field">
          <FieldName hint="style.mood">Mood</FieldName>
          <DraftInput
            {...field("mood")}
            aria-label="Mood"
            placeholder="Quiet, wintry, a little mysterious"
          />
        </div>
        <div className="field">
          <FieldName hint="style.palette">Palette notes</FieldName>
          <DraftInput
            {...field("palette")}
            aria-label="Palette notes"
            placeholder="Deep blue night, mustard yellow, red"
          />
        </div>
        <div className="field">
          <FieldName hint="style.references">
            Reference pictures (optional, up to {STYLE_REFERENCE_LIMIT})
          </FieldName>
          <p className="muted">
            A town, a room, a landscape and an object. Don’t use pictures with people. People come
            from your actors. References shape the style board only; scenes are drawn from your
            words.
          </p>
          <div className="thumbs">
            {references.map((picture) => (
              <figure key={picture.candidateId}>
                <Zoomable root={library.root} path={picture.path} alt="Style reference" />
                <button
                  type="button"
                  aria-label="Remove picture"
                  onClick={() => void removePicture(picture)}
                >
                  ×
                </button>
              </figure>
            ))}
            {references.length < STYLE_REFERENCE_LIMIT && (
              <button type="button" className="thumbs__add" onClick={() => void addReference()}>
                + Reference picture
              </button>
            )}
          </div>
        </div>
      </div>

      <section className="panel actor-step" aria-label="Style board">
        <h2>Style board</h2>
        <p className="muted">
          One picture with four sample scenes: a beach, a kitchen, an old man and a forest path.
          Adjust and test again until you like it, then Save.
        </p>
        <DrawButton
          choice={choice}
          onChoice={setChoice}
          label={board ? "Test again" : "Test this style"}
          blocked={blocked}
          onDraw={() => void draw((c) => styleBoardJobs(c, style.id))}
          onUpload={() => void upload("board")}
          uploadLabel="Upload a board…"
        />
        <PendingCards ownerId={style.id} slot="board" shape="board" quiet={!!board} />
        {board && <EndedNotes ended={boardJobs} />}
        {board ? (
          <div className={fresh ? "boards-compare" : "board-main"}>
            <PictureCard
              root={library.root}
              picture={board}
              shape="board"
              title={fresh ? "In use" : undefined}
              alt="Style board"
              note={<Version picture={board} />}
            >
              {choice !== "upload" && (
                <TextButton onClick={() => setRedoing(board)}>Redo</TextButton>
              )}
              <TextButton danger onClick={() => void removePicture(board)}>
                Delete
              </TextButton>
            </PictureCard>
            {fresh && (
              <PictureCard
                root={library.root}
                picture={fresh}
                shape="board"
                title="New version"
                alt="Style board, new version"
                selected
                note={<Version picture={fresh} />}
              >
                <TextButton onClick={() => useBoard(fresh)}>Use the new one</TextButton>
                <TextButton
                  onClick={() => void run(() => library.db.batch(settleStatements(fresh)))}
                >
                  Keep the old one
                </TextButton>
                <TextButton danger onClick={() => void removePicture(fresh)}>
                  Delete
                </TextButton>
              </PictureCard>
            )}
          </div>
        ) : (
          boardJobs.length === 0 &&
          (style.preset ? (
            <div className="board-main">
              <p className="muted">The board of the style this was copied from:</p>
              <StyleBoard root={library.root} style={presetSnapshot(findPreset(style.preset)!)} />
            </div>
          ) : (
            <p className="muted">No board yet.</p>
          ))
        )}
        {earlier.length > 0 && (
          <>
            <h3>Other boards</h3>
            <div className="picture-grid picture-grid--wide">
              {earlier.map((picture) => (
                <PictureCard
                  key={picture.candidateId}
                  root={library.root}
                  picture={picture}
                  shape="board"
                  alt="Earlier style board"
                  note={<Version picture={picture} />}
                >
                  <TextButton onClick={() => useBoard(picture)}>Use this board</TextButton>
                  <TextButton danger onClick={() => void removePicture(picture)}>
                    Delete
                  </TextButton>
                </PictureCard>
              ))}
            </div>
          </>
        )}
        {redoing && (
          <RedoDialog
            title="Redo this style board"
            onClose={() => setRedoing(null)}
            onRedo={(instruction, mode) =>
              void draw((c) =>
                styleRedoJobs(c, style.id, {
                  candidateId: redoing.candidateId,
                  instruction,
                  mode,
                }),
              )
            }
          />
        )}
      </section>

      <section className="panel actor-step" aria-label="Your own scene">
        <h2>Test with my own scene</h2>
        <p className="muted">
          Drawn from words only, exactly as a shot will be: reference pictures are not used.
        </p>
        <FieldName hint="style.scene">Your scene</FieldName>
        <input
          type="text"
          aria-label="Your scene"
          value={scene}
          placeholder="A boy waiting at a bus stop on a snowy night"
          onChange={(e) => setScene(e.target.value)}
        />
        <DrawButton
          choice={sceneChoice}
          onChoice={setSceneChoice}
          label="Test with my own scene"
          primary={false}
          blocked={blocked ?? (scene.trim() ? null : "Describe your scene.")}
          onDraw={() => void draw((c) => styleSceneJobs(c, style.id, scene))}
          onUpload={() => void upload("scene")}
        />
        <div className="picture-grid picture-grid--wide">
          {scenes.map((picture) => (
            <PictureCard
              key={picture.candidateId}
              root={library.root}
              picture={picture}
              shape="scene"
              alt="Scene test"
            >
              <TextButton danger onClick={() => void removePicture(picture)}>
                Delete
              </TextButton>
            </PictureCard>
          ))}
          <PendingCards ownerId={style.id} slot="scene" shape="scene" />
        </div>
      </section>

      <button type="button" className="link-button danger-text" onClick={() => void remove()}>
        Delete style
      </button>
    </div>
  );
}
