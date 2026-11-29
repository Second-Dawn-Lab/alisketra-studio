// Photos of a real person for an actor, and the three ways of using them. "Keep the likeness" and "Transform my
// photo" ask for the user's confirmation before a photo is used.

import { useState } from "react";
import { useLibrary } from "../../app/context.ts";
import { Pills } from "../../components/common.tsx";
import { ConsentDialog } from "../../components/Consent.tsx";
import { useDraw } from "../../components/Draw.tsx";
import { FieldName, Info } from "../../components/Info.tsx";
import {
  EndedNotes,
  isActive,
  TextButton,
  useSlotJobs,
  Zoomable,
} from "../../components/PictureCard.tsx";
import { JobRow } from "../../components/Studio.tsx";
import {
  CUTOUT_SLOT,
  LIKENESS_LEVELS,
  PHOTO_ROLES,
  REFERENCE_LIMIT,
  REFERENCE_SLOT,
  type PhotoRole,
} from "../../data/photoshoot.ts";
import {
  confirmPhotos,
  cutoutsOf,
  listActorPictures,
  photosOf,
  updateVersion,
  uploadActorPicture,
  type Photo,
} from "../../data/repo/actors.ts";
import type { Candidate } from "../../data/repo/images.ts";
import { actorCutoutJobs } from "../../data/services/generate.ts";
import type { Actor, ActorVersion, ReferenceMode } from "../../data/types.ts";
import { pickImage } from "../../platform/tauri.ts";

const MODES: { value: ReferenceMode; label: string; about: string }[] = [
  {
    value: "inspiration",
    label: "Inspiration",
    about: "A new person, loosely inspired by the photo.",
  },
  {
    value: "likeness",
    label: "Keep the likeness",
    about: "The person in the photo, with the age, build and look described above.",
  },
  {
    value: "transform",
    label: "Transform my photo",
    about: "Turns the person in your photos into the actor, in the chosen look.",
  },
];

interface Props {
  actor: Actor;
  version: ActorVersion;
  locked: boolean;
  pictures: Candidate[];
  remove: (picture: Candidate) => void;
}

export function ActorPhotos({ actor, version, locked, pictures, remove }: Props) {
  const { library, run, confirm } = useLibrary();
  const { draw } = useDraw();
  // Answers the open consent question; `null` while none is open.
  const [consent, setConsent] = useState<((agreed: boolean) => void) | null>(null);
  const mode = version.referenceMode;
  const photos = photosOf(pictures);
  const cutouts = cutoutsOf(pictures);
  const real = mode !== "inspiration";
  const unconfirmed = real ? photos.filter((p) => !p.consentAt) : [];

  const askConsent = () =>
    new Promise<boolean>((resolve) =>
      setConsent(() => (agreed: boolean) => {
        setConsent(null);
        resolve(agreed);
      }),
    );

  const cutOut = (ids: string[]) =>
    ids.length && void draw((c) => actorCutoutJobs(c, version.id, ids));

  /** The photos that still wait for their background to go. */
  const uncut = () => photos.filter((p) => !cutouts.has(p.path)).map((p) => p.candidateId);

  const switchTo = async (next: ReferenceMode) => {
    if (locked || next === mode) return;
    const asks = next !== "inspiration" && photos.some((p) => !p.consentAt);
    if (asks && !(await askConsent())) return;
    const done = await run(async () => {
      await updateVersion(library.db, version.id, { referenceMode: next });
      if (asks) await confirmPhotos(library.db, version.id, new Date().toISOString());
      return true;
    });
    if (done && next === "transform") cutOut(uncut());
  };

  const confirmWaiting = async () => {
    if (!(await askConsent())) return;
    const done = await run(async () => {
      await confirmPhotos(library.db, version.id, new Date().toISOString());
      return true;
    });
    if (done && mode === "transform") cutOut(uncut());
  };

  const add = async (role?: PhotoRole) => {
    let consentAt: string | undefined;
    if (real) {
      if (!(await askConsent())) return;
      consentAt = new Date().toISOString();
    } else {
      const yes = await confirm({
        title: "Upload a reference photo",
        message:
          "Only use photos of people who agreed to this. The photo stays in your studio library: it is not copied into projects or their exports.",
        confirmLabel: "Choose photo…",
        tone: "primary",
      });
      if (!yes) return;
    }
    const file = await pickImage(`A photo for ${actor.name}`);
    if (!file) return;
    const added = await run(async () => {
      await uploadActorPicture(library, version.id, REFERENCE_SLOT, file, { consentAt, role });
      return photosOf(await listActorPictures(library.db, version.id));
    });
    const photo = role && added?.find((p) => p.role === role);
    if (photo) cutOut([photo.candidateId]);
  };

  return (
    <div className="field actor-photos">
      <FieldName hint="actor.photos">
        Photos of a real person (optional, up to {REFERENCE_LIMIT})
      </FieldName>
      <div className="row">
        <Pills
          label="How to use the photos"
          value={mode}
          options={MODES.map((m) => ({ value: m.value, label: m.label }))}
          onChange={(next) => void switchTo(next)}
        />
        <Info hint="actor.photoMode" />
      </div>
      <p className="muted">{MODES.find((m) => m.value === mode)!.about}</p>

      {mode === "transform" ? (
        <>
          <div className="photo-roles">
            {PHOTO_ROLES.map((role) => (
              <RoleCard
                key={role.value}
                label={role.label}
                versionId={version.id}
                locked={locked}
                photo={photos.find((p) => p.role === role.value)}
                cutouts={cutouts}
                add={() => void add(role.value)}
                remove={remove}
                cutOut={(id) => cutOut([id])}
              />
            ))}
          </div>
          <div className="field">
            <FieldName hint="actor.likeness">How close to the photo</FieldName>
            <Pills
              label="Likeness"
              value={version.likeness}
              options={LIKENESS_LEVELS.map((l) => ({ ...l }))}
              onChange={(likeness) =>
                !locked && void run(() => updateVersion(library.db, version.id, { likeness }))
              }
            />
          </div>
          <p className="muted">
            Check “Face and body” above: the app can’t read hair, beard or glasses from a photo, so
            add what matters. Without a full-body photo, the body follows the body type and height.
          </p>
        </>
      ) : (
        <div className="thumbs">
          {photos.map((photo) => (
            <figure key={photo.candidateId}>
              <Zoomable root={library.root} path={photo.path} alt="Reference photo" />
              {!locked && (
                <button type="button" aria-label="Remove photo" onClick={() => remove(photo)}>
                  ×
                </button>
              )}
            </figure>
          ))}
          {!locked && photos.length < REFERENCE_LIMIT && (
            <button type="button" className="thumbs__add" onClick={() => void add()}>
              Upload reference photo(s)
            </button>
          )}
        </div>
      )}

      {unconfirmed.length > 0 && !locked && (
        <p className="notice row">
          <span>
            {unconfirmed.length === 1 ? "A photo needs" : "Some photos need"} your confirmation
            before use.
          </span>
          <TextButton onClick={() => void confirmWaiting()}>Confirm…</TextButton>
        </p>
      )}
      {photos.length > 0 && (
        <span className="muted">
          Photos stay in your studio library: they are not copied into projects or their exports.
        </span>
      )}
      {consent && <ConsentDialog onAnswer={consent} />}
    </div>
  );
}

/** One of the photos of "Transform my photo", with the picture the app made of it. */
function RoleCard(props: {
  label: string;
  versionId: string;
  locked: boolean;
  photo: Photo | undefined;
  cutouts: Map<string, Candidate>;
  add: () => void;
  remove: (picture: Candidate) => void;
  cutOut: (photoId: string) => void;
}) {
  const { library } = useLibrary();
  const { photo, locked } = props;
  const jobs = useSlotJobs(props.versionId, `${CUTOUT_SLOT}:${photo?.candidateId ?? ""}`);
  const cutout = photo && props.cutouts.get(photo.path);
  return (
    <div className="photo-role" role="group" aria-label={props.label}>
      <strong>{props.label}</strong>
      {!photo ? (
        <button type="button" className="thumbs__add" disabled={locked} onClick={props.add}>
          Upload photo…
        </button>
      ) : (
        <>
          <div className="photo-role__pictures">
            <figure>
              <Zoomable root={library.root} path={photo.path} alt={`${props.label}: photo`} />
              <figcaption>Photo</figcaption>
            </figure>
            {cutout && (
              <figure>
                <Zoomable
                  root={library.root}
                  path={cutout.path}
                  alt={`${props.label}: without background`}
                />
                <figcaption>Used to draw</figcaption>
              </figure>
            )}
          </div>
          {jobs
            .filter((job) => !cutout || isActive(job))
            .map((job) => (
              <JobRow key={job.id} job={job} dismiss />
            ))}
          {cutout && <EndedNotes ended={jobs} />}
          {!locked && (
            <div className="row">
              {!jobs.some(isActive) && (
                <TextButton onClick={() => props.cutOut(photo.candidateId)}>
                  {cutout ? "Remove background again" : "Remove background"}
                </TextButton>
              )}
              <TextButton onClick={props.add}>Replace…</TextButton>
              <TextButton danger onClick={() => props.remove(photo)}>
                Delete
              </TextButton>
            </div>
          )}
        </>
      )}
    </div>
  );
}
