// Cast: the global actor library, and this project's characters mapped to actors.

import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { DraftArea, DraftInput, Empty, PageHeader, Picture } from "../../components/common.tsx";
import { Mascot } from "../../components/Mascot.tsx";
import {
  addActor,
  addActorImage,
  deleteActor,
  listActors,
  removeActorImage,
  updateActor,
} from "../../data/repo/actors.ts";
import {
  addCharacter,
  deleteCharacter,
  listCharacters,
  updateCharacter,
} from "../../data/repo/characters.ts";
import { syncActors } from "../../data/services/actorSync.ts";
import type { Actor, Character } from "../../data/types.ts";
import { pickImage } from "../../platform/tauri.ts";

export function Cast() {
  const { project, db, workspace, library, run, confirm } = useProject();
  const { data: actors } = useQuery(() => listActors(library.db), [library]);
  const { data: characters } = useQuery(() => listCharacters(db), [db]);
  if (!actors || !characters) return null;

  /** A change to an actor or a casting, followed by the project's copy of its actors. */
  const withSync = (change: () => Promise<unknown>) => async () => {
    await change();
    await syncActors(workspace, library);
  };

  const newActor = () => void run(() => addActor(library.db));
  const newCharacter = () => void run(() => addCharacter(db));

  const removeActor = async (actor: Actor) => {
    const used = characters.filter((c) => c.actorId === actor.id).map((c) => c.name);
    const yes = await confirm({
      title: `Delete actor “${actor.name}”?`,
      message: `The actor is removed from your library, for all projects.${used.length ? ` Here, ${used.join(", ")} will have no actor.` : ""}`,
      confirmLabel: "Delete actor",
    });
    if (yes) await run(withSync(() => deleteActor(library, actor.id)));
  };

  const addImage = async (actor: Actor) => {
    const file = await pickImage(`A picture of ${actor.name}`);
    if (file) await run(withSync(() => addActorImage(library, actor.id, file)));
  };

  const removeImage = async (imageId: string) => {
    const yes = await confirm({
      title: "Remove this picture?",
      message: "It is removed from the actor in your library.",
      confirmLabel: "Remove picture",
    });
    if (yes) await run(withSync(() => removeActorImage(library, imageId)));
  };

  const removeCharacter = async (character: Character) => {
    const yes = await confirm({
      title: `Delete character “${character.name}”?`,
      message: "The actor stays in your library.",
      confirmLabel: "Delete character",
    });
    if (yes) await run(withSync(() => deleteCharacter(db, character.id)));
  };

  return (
    <div className="page">
      <PageHeader title="Cast" hint="Actors are reusable across all your projects.">
        {actors.length > 0 && (
          <>
            <Button onClick={newActor}>Add actor</Button>
            <Button variant="primary" onClick={newCharacter}>
              Add character
            </Button>
          </>
        )}
      </PageHeader>

      <h2>Actors</h2>
      {actors.length === 0 ? (
        <Empty
          line="No actors yet. An actor is a face you can cast in any project."
          action={
            <Button variant="primary" onClick={newActor}>
              Add actor
            </Button>
          }
        />
      ) : (
        <div className="card-grid">
          {actors.map((actor) => (
            <article key={actor.id} className="library-card">
              <div className="library-card__cover">
                {actor.images[0] ? (
                  <Picture root={library.root} path={actor.images[0].path} alt={actor.name} />
                ) : (
                  <Mascot size={56} />
                )}
              </div>
              <div className="library-card__body">
                <DraftInput
                  className="title-input"
                  aria-label="Actor name"
                  saveKey={`actor-name:${actor.id}`}
                  value={actor.name}
                  save={(name) => withSync(() => updateActor(library.db, actor.id, { name }))()}
                />
                <DraftArea
                  aria-label={`Notes about ${actor.name}`}
                  placeholder="Notes: looks, age, voice…"
                  rows={3}
                  saveKey={`actor-notes:${actor.id}`}
                  value={actor.notes}
                  save={(notes) => withSync(() => updateActor(library.db, actor.id, { notes }))()}
                />
                <div className="thumbs">
                  {actor.images.map((image) => (
                    <figure key={image.id}>
                      <Picture
                        root={library.root}
                        path={image.path}
                        alt={`${actor.name}, reference`}
                      />
                      <button
                        type="button"
                        aria-label="Remove picture"
                        onClick={() => void removeImage(image.id)}
                      >
                        ×
                      </button>
                    </figure>
                  ))}
                  <button
                    type="button"
                    className="thumbs__add"
                    onClick={() => void addImage(actor)}
                  >
                    + Picture
                  </button>
                </div>
                <button
                  type="button"
                  className="link-button danger-text"
                  onClick={() => void removeActor(actor)}
                >
                  Delete actor
                </button>
              </div>
            </article>
          ))}
        </div>
      )}

      <h2>Characters in {project.name}</h2>
      {characters.length === 0 ? (
        <Empty
          small
          line="No characters yet. Add who appears in this story and cast an actor."
          action={<Button onClick={newCharacter}>Add character</Button>}
        />
      ) : (
        <div className="panel list">
          {characters.map((character) => (
            <div key={character.id} className="list__row">
              <DraftInput
                aria-label="Character name"
                saveKey={`character:${character.id}`}
                value={character.name}
                save={(name) => updateCharacter(db, character.id, { name })}
              />
              <span className="muted">played by</span>
              <select
                className="dw-select"
                aria-label={`Actor for ${character.name}`}
                value={character.actorId ?? ""}
                onChange={(e) => {
                  const actorId = e.target.value || null;
                  void run(withSync(() => updateCharacter(db, character.id, { actorId })));
                }}
              >
                <option value="">Nobody yet</option>
                {actors.map((a) => (
                  <option key={a.id} value={a.id}>
                    {a.name}
                  </option>
                ))}
              </select>
              <button
                type="button"
                className="link-button danger-text"
                onClick={() => void removeCharacter(character)}
              >
                Delete
              </button>
            </div>
          ))}
        </div>
      )}
    </div>
  );
}
