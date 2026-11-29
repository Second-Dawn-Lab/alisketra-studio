// Cast: the characters of this story, each played by an actor from the studio library, in a wardrobe. A costume test
// shows how they look in this project; the approved picture is kept with the project.

import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea, DraftInput, Empty, PageHeader, Picture } from "../../components/common.tsx";
import { DrawButton, useDraw, useDrawChoice } from "../../components/Draw.tsx";
import { Mascot } from "../../components/Mascot.tsx";
import {
  EndedNotes,
  PendingCards,
  PictureCard,
  TextButton,
  useSlotJobs,
} from "../../components/PictureCard.tsx";
import { CANDIDATE_SLOT } from "../../data/photoshoot.ts";
import { addActor, listActorPictures, listActors } from "../../data/repo/actors.ts";
import {
  addCharacter,
  approveCostume,
  characterOwner,
  COSTUME_SLOT,
  costumeContext,
  deleteCharacter,
  listCharacters,
  listCostumePictures,
  updateCharacter,
} from "../../data/repo/characters.ts";
import { removeCandidate, uploadCandidate, type Candidate } from "../../data/repo/images.ts";
import type { StyleSnapshot } from "../../data/repo/styles.ts";
import { syncActors } from "../../data/services/actorSync.ts";
import { castVersion, costumeJobs, looksLikeProject } from "../../data/services/generate.ts";
import type { Actor, Character } from "../../data/types.ts";
import { pickImage, tauriHost } from "../../platform/tauri.ts";
import { ProjectStyleDialog, useProjectStyle } from "./ProjectStyle.tsx";
import { FieldName, Info } from "../../components/Info.tsx";

export function Cast() {
  const { project, db, library, run } = useProject();
  const { data: actors } = useQuery(() => listActors(library.db), [library]);
  const { data: characters } = useQuery(() => listCharacters(db), [db]);
  const style = useProjectStyle();
  const [picking, setPicking] = useState(false);
  if (!actors || !characters || !style) return null;

  const add = () => void run(() => addCharacter(db));

  return (
    <div className="page">
      <PageHeader title="Cast" hint={`The characters of ${project.name}, and who plays them.`}>
        {characters.length > 0 && (
          <Button variant="primary" onClick={add}>
            Add character
          </Button>
        )}
      </PageHeader>

      {characters.length > 0 && !style.style && (
        <div className="notice notice--bar" role="status">
          <span>Pick a style for this project to run costume tests.</span>
          <Button onClick={() => setPicking(true)}>Choose a style</Button>
        </div>
      )}
      {picking && <ProjectStyleDialog onClose={() => setPicking(false)} />}

      {characters.length === 0 ? (
        <Empty
          line="No characters yet. Add who appears in this story and cast an actor."
          action={
            <Button variant="primary" onClick={add}>
              Add character
            </Button>
          }
        />
      ) : (
        characters.map((character) => (
          <CharacterCard
            key={character.id}
            character={character}
            actors={actors}
            style={style.style}
          />
        ))
      )}
    </div>
  );
}

function CharacterCard(props: {
  character: Character;
  actors: Actor[];
  style: StyleSnapshot | null;
}) {
  const { character, actors, style } = props;
  const { db, workspace, library, path, navigate, run, confirm } = useProject();
  const actor = actors.find((a) => a.id === character.actorId) ?? null;

  /** A change to the casting, followed by the project's copy of its actors. */
  const withSync = (change: () => Promise<unknown>) =>
    run(async () => {
      await change();
      await syncActors(workspace, library);
    });

  const cast = async (value: string) => {
    if (value !== "new") {
      await withSync(() => updateCharacter(db, character.id, { actorId: value || null }));
      return;
    }
    let actorId = "";
    await withSync(async () => {
      actorId = await addActor(library.db);
      await updateCharacter(db, character.id, { actorId });
    });
    if (actorId) navigate({ screen: "actor", actorId });
  };

  const remove = async () => {
    const yes = await confirm({
      title: `Delete character “${character.name}”?`,
      message: "Their costume pictures are deleted. The actor stays in your library.",
      confirmLabel: "Delete character",
    });
    if (yes) await withSync(() => deleteCharacter(workspace, character.id));
  };

  const portrait = character.costumePath
    ? { root: path, path: character.costumePath }
    : actor?.coverPath
      ? { root: library.root, path: actor.coverPath }
      : null;

  return (
    <article className="panel character" aria-label={character.name}>
      <div className="character__head">
        <div className="character__portrait">
          {portrait ? <Picture {...portrait} alt={character.name} /> : <Mascot size={44} />}
        </div>
        <div className="character__fields">
          <div className="row">
            <DraftInput
              className="title-input"
              aria-label="Character name"
              saveKey={`character:${character.id}`}
              value={character.name}
              save={(name) => updateCharacter(db, character.id, { name })}
            />
            <Info hint="character.name" />
            <span className="muted">played by</span>
            <select
              className="dw-select"
              aria-label={`Actor for ${character.name}`}
              value={character.actorId ?? ""}
              onChange={(e) => void cast(e.target.value)}
            >
              <option value="">Nobody yet</option>
              {actors.map((a) => (
                <option key={a.id} value={a.id}>
                  {a.name}
                  {a.approved ? "" : " (draft)"}
                </option>
              ))}
              <option value="new">Create new actor…</option>
            </select>
            <Info hint="character.actor" />
            {actor && (
              <TextButton onClick={() => navigate({ screen: "actor", actorId: actor.id })}>
                Open actor
              </TextButton>
            )}
          </div>
          <div className="field">
            <FieldName hint="character.wardrobe">
              Wardrobe: the default outfit in this story
            </FieldName>
            <DraftArea
              aria-label="Wardrobe"
              saveKey={`wardrobe:${character.id}`}
              value={character.wardrobe}
              save={(wardrobe) => updateCharacter(db, character.id, { wardrobe })}
              placeholder="A mustard yellow puffer jacket, dark blue jeans, a red scarf and brown boots"
              rows={2}
              grow
            />
          </div>
        </div>
      </div>
      {actor && <CostumeTest character={character} actor={actor} style={style} />}
      <button type="button" className="link-button danger-text" onClick={() => void remove()}>
        Delete character
      </button>
    </article>
  );
}

function CostumeTest(props: { character: Character; actor: Actor; style: StyleSnapshot | null }) {
  const { character, actor, style } = props;
  const { db, workspace, library, path, run, confirm } = useProject();
  const version = castVersion(actor);
  const { data } = useQuery(async () => {
    const pictures = await listCostumePictures(db, character.id);
    const master = (await listActorPictures(library.db, version.id)).find(
      (p) => p.slot === CANDIDATE_SLOT && p.chosen,
    );
    return { pictures, master };
  }, [db, library, character.id, version.id]);
  const { draw, asking } = useDraw();
  const [choice, setChoice] = useDrawChoice();
  const pending = useSlotJobs(character.id, COSTUME_SLOT);
  if (!data) return null;
  const { pictures, master } = data;

  const restyle = !!style && !looksLikeProject(version.style, style);
  const kind = restyle ? "Costume test" : "Wardrobe test";
  const blocked = !master
    ? `${actor.name} needs a master picture first.`
    : !style
      ? "Pick a style for this project first."
      : !character.wardrobe.trim()
        ? "Describe the wardrobe first."
        : asking
          ? "Preparing…"
          : null;

  /** Why a picture no longer shows how things are, or `null`. */
  const outdated = (picture: Candidate): string | null => {
    const made = costumeContext(picture);
    if (!made) return null;
    if (made.actorId !== actor.id) return "Shows an earlier actor";
    if (master && made.masterPath !== master.path) return "Shows the actor’s earlier look";
    if (made.wardrobe !== character.wardrobe.trim()) return "Shows an earlier wardrobe";
    const wanted = restyle ? `${style!.styleId}@${style!.version}` : "";
    return made.restyledTo !== wanted ? "Drawn for an earlier style" : null;
  };

  const upload = async () => {
    const file = await pickImage(`${character.name} in costume`);
    if (file) {
      await run(() =>
        uploadCandidate(workspace, characterOwner(character.id), file, { slot: COSTUME_SLOT }),
      );
    }
  };

  const remove = async (picture: Candidate) => {
    const yes = await confirm({
      title: "Delete this picture?",
      message: "It is removed from the project.",
      confirmLabel: "Delete picture",
    });
    if (yes) await run(() => removeCandidate(workspace, picture.candidateId));
  };

  return (
    <div className="character__test">
      <h3>{kind}</h3>
      <p className="muted">
        {restyle
          ? `${actor.name} is redrawn in the project’s style, wearing the wardrobe, as the same person.`
          : `${actor.name} already looks like this project: only the wardrobe changes.`}{" "}
        Approve the picture that is right.
      </p>
      <DrawButton
        choice={choice}
        onChoice={setChoice}
        label={`Draw ${kind.toLowerCase()}`}
        blocked={blocked}
        onDraw={() => void draw((c) => costumeJobs(c, tauriHost, workspace, character.id))}
        onUpload={() => void upload()}
      />
      {(pictures.length > 0 || pending.length > 0) && (
        <div className="picture-grid">
          {pictures.map((picture, i) => (
            <PictureCard
              key={picture.candidateId}
              root={path}
              picture={picture}
              alt={`${character.name}, costume ${i + 1}`}
              selected={picture.chosen}
              note={outdated(picture) && <span className="muted">{outdated(picture)}</span>}
            >
              {picture.chosen ? (
                <strong className="accent-text">✓ Approved for this project</strong>
              ) : (
                <TextButton
                  onClick={() =>
                    void run(() => approveCostume(db, character.id, picture.candidateId))
                  }
                >
                  Approve for this project
                </TextButton>
              )}
              <TextButton danger onClick={() => void remove(picture)}>
                Delete
              </TextButton>
            </PictureCard>
          ))}
          <PendingCards ownerId={character.id} slot={COSTUME_SLOT} quiet={pictures.length > 0} />
        </div>
      )}
      {pictures.length > 0 && <EndedNotes ended={pending} />}
    </div>
  );
}
