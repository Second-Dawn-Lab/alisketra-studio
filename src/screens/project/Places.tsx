// Places: where scenes happen, with facts that stay true and reference pictures.

import { Button } from "@seconddawn/ui";
import { useProject } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import {
  DraftArea,
  DraftInput,
  Empty,
  PageHeader,
  Picture,
  SourceBadge,
} from "../../components/common.tsx";
import { sourcesByPath } from "../../data/repo/images.ts";
import {
  addPlace,
  addPlaceImage,
  deletePlace,
  listPlaces,
  removePlaceImage,
  updatePlace,
} from "../../data/repo/places.ts";
import type { Place } from "../../data/types.ts";
import { pickImage } from "../../platform/tauri.ts";
import { FieldName, Info } from "../../components/Info.tsx";

export function Places() {
  const { db, workspace, path, run, confirm } = useProject();
  const { data: places } = useQuery(() => listPlaces(db), [db]);
  const { data: source } = useQuery(() => sourcesByPath(db), [db]);
  if (!places || !source) return null;

  const add = () => void run(() => addPlace(db));

  const remove = async (place: Place) => {
    const yes = await confirm({
      title: `Delete “${place.name}”?`,
      message: "Its facts and pictures are deleted. Scenes set here stay, without a place.",
      confirmLabel: "Delete place",
    });
    if (yes) await run(() => deletePlace(workspace, place.id));
  };

  const upload = async (place: Place) => {
    const file = await pickImage(`A reference picture of ${place.name}`);
    if (file) await run(() => addPlaceImage(workspace, place.id, file));
  };

  const removeImage = async (imageId: string) => {
    const yes = await confirm({
      title: "Remove this picture?",
      message: "The reference picture is deleted from the project.",
      confirmLabel: "Remove picture",
    });
    if (yes) await run(() => removePlaceImage(workspace, imageId));
  };

  return (
    <div className="page">
      <PageHeader
        title="Places"
        hint="Locations belong to this project. Their facts stay true in every shot."
      >
        {places.length > 0 && (
          <Button variant="primary" onClick={add}>
            Add place
          </Button>
        )}
      </PageHeader>

      {places.length === 0 && (
        <Empty
          line="No places yet. Describe where your scenes happen."
          action={
            <Button variant="primary" onClick={add}>
              Add place
            </Button>
          }
        />
      )}

      {places.map((place) => (
        <article key={place.id} className="panel place">
          <div className="place__pictures">
            {place.images.map((image) => (
              <figure key={image.id}>
                <Picture root={path} path={image.path} alt={`${place.name}, reference`} />
                <SourceBadge text={source(image.path)} />
                <button
                  type="button"
                  aria-label="Remove picture"
                  onClick={() => void removeImage(image.id)}
                >
                  ×
                </button>
              </figure>
            ))}
            <button type="button" className="add-tile" onClick={() => void upload(place)}>
              + Upload image
              {place.images.length === 0 && (
                <small>Reference pictures show what this place looks like.</small>
              )}
            </button>
          </div>
          <div className="place__text">
            <div className="row">
              <DraftInput
                className="title-input"
                aria-label="Place name"
                saveKey={`place-name:${place.id}`}
                value={place.name}
                save={(name) => updatePlace(db, place.id, { name })}
              />
              <Info hint="place.name" />
            </div>
            <p className="muted">
              Used in {place.shotCount} {place.shotCount === 1 ? "shot" : "shots"}
            </p>
            <div className="field">
              <FieldName hint="place.facts">Fixed facts, one per line</FieldName>
              <DraftArea
                aria-label="Fixed facts, one per line"
                className="reading"
                saveKey={`place-facts:${place.id}`}
                value={place.facts}
                save={(facts) => updatePlace(db, place.id, { facts })}
                placeholder={"Glass shelter\nStreetlamp on the left"}
                rows={4}
                grow
              />
            </div>
            <button
              type="button"
              className="link-button danger-text"
              onClick={() => void remove(place)}
            >
              Delete place
            </button>
          </div>
        </article>
      ))}
    </div>
  );
}
