// An actor's page, the casting photoshoot from top to bottom: describe (or upload a photo), candidates, master
// picture, sheet, consistency test, approval.

import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useLibrary } from "../../app/context.ts";
import { useQuery } from "../../app/hooks.ts";
import { useJobs } from "../../app/studio.ts";
import { DraftArea, DraftInput, Empty, Picture, Pills } from "../../components/common.tsx";
import { DrawButton, useDraw, useDrawChoice, type DrawChoice } from "../../components/Draw.tsx";
import { FieldName, Info } from "../../components/Info.tsx";
import { OutfitDialog } from "../../components/OutfitDialog.tsx";
import {
  EndedNotes,
  isActive,
  PendingCards,
  PictureCard,
  TextButton,
  useSlotJobs,
} from "../../components/PictureCard.tsx";
import { RedoDialog } from "../../components/Redo.tsx";
import { JobRow } from "../../components/Studio.tsx";
import { StylePicker } from "../../components/StylePicker.tsx";
import type { HintKey } from "../../data/hints.ts";
import { AGES, BODIES, GENDERS, HEIGHTS, OUTFITS, outfitWords } from "../../data/identity.ts";
import { outfitFromInstruction, outfitOf, sameOutfit, showsOldOutfit } from "../../data/outfit.ts";
import {
  CANDIDATE_COUNTS,
  CANDIDATE_SLOT,
  CLOSEUP_SLOT,
  DEFAULT_CANDIDATE_COUNT,
  EXPRESSION_TILES,
  readiness,
  TEST_TILES,
  TRANSFORM_COUNT,
  VIEW_TILES,
  type Tile,
} from "../../data/photoshoot.ts";
import { inVersionOrder, lineage, lineageLabel, type RedoMode } from "../../data/redo.ts";
import {
  approveVersion,
  chooseActorPicture,
  cutoutsOf,
  deleteActor,
  getActor,
  keepCurrentPicture,
  listActorPictures,
  markTestPose,
  newDraft,
  outfitLocked,
  photosOf,
  removeActorPicture,
  setActorStyle,
  updateActor,
  updateVersion,
  uploadActorPicture,
} from "../../data/repo/actors.ts";
import type { Candidate } from "../../data/repo/images.ts";
import { listStyleOptions } from "../../data/repo/styles.ts";
import { syncActors } from "../../data/services/actorSync.ts";
import {
  actorCandidateJobs,
  actorRedoJobs,
  actorViewJobs,
  jobSubject,
} from "../../data/services/generate.ts";
import type { Actor, ActorVersion } from "../../data/types.ts";
import { pickImage } from "../../platform/tauri.ts";
import { ActorPhotos } from "./ActorPhotos.tsx";

export function ActorPage({ actorId }: { actorId: string }) {
  const { library, navigate } = useLibrary();
  const { data } = useQuery(async () => {
    const actor = await getActor(library.db, actorId);
    const pictures = actor ? await listActorPictures(library.db, actor.latest.id) : [];
    return { actor, pictures };
  }, [library, actorId]);
  if (!data) return null;
  if (!data.actor) {
    return (
      <Empty
        line="This actor no longer exists."
        action={<Button onClick={() => navigate({ screen: "actors" })}>← Actors</Button>}
      />
    );
  }
  return <Photoshoot actor={data.actor} pictures={data.pictures} />;
}

interface Shoot {
  actor: Actor;
  version: ActorVersion;
  /** Approved: nothing about this version changes any more. */
  locked: boolean;
  pictures: Candidate[];
  setCover: (picture: Candidate) => void;
  upload: (slot: string) => void;
  remove: (picture: Candidate) => void;
  choose: (picture: Candidate, outfit?: string) => void;
}

function Photoshoot({ actor, pictures }: { actor: Actor; pictures: Candidate[] }) {
  const { library, project, navigate, run, confirm } = useLibrary();
  const version = actor.latest;
  const locked = version.status === "approved";

  const shoot: Shoot = {
    actor,
    version,
    locked,
    pictures,
    setCover: (picture) =>
      void run(() => updateActor(library.db, actor.id, { coverImageId: picture.id })),
    upload: (slot) =>
      void (async () => {
        const file = await pickImage(`A picture of ${actor.name}`);
        if (file) await run(() => uploadActorPicture(library, version.id, slot, file));
      })(),
    remove: (picture) =>
      void (async () => {
        const yes = await confirm({
          title: "Delete this picture?",
          message: "It is removed from the actor.",
          confirmLabel: "Delete picture",
        });
        if (yes) await run(() => removeActorPicture(library, version.id, picture.candidateId));
      })(),
    choose: (picture, outfit) =>
      void run(() => chooseActorPicture(library.db, version.id, picture.candidateId, outfit)),
  };

  const removeActor = async () => {
    const yes = await confirm({
      title: `Delete actor “${actor.name}”?`,
      message:
        "The actor and all their pictures are removed from your library. Characters they play will have no actor.",
      confirmLabel: "Delete actor",
    });
    if (!yes) return;
    navigate({ screen: "actors" });
    await run(async () => {
      await deleteActor(library, actor.id);
      if (project) await syncActors(project.workspace, library);
    });
  };

  const approvedNumber = actor.approved?.number;

  return (
    <div className="page actor-page">
      <header className="page-header">
        <div className="actor-page__name">
          <div className="row">
            <DraftInput
              className="title-input title-input--large"
              aria-label="Actor name"
              saveKey={`actor-name:${actor.id}`}
              value={actor.name}
              save={(name) => updateActor(library.db, actor.id, { name })}
            />
            <Info hint="actor.name" />
          </div>
          <p className="row">
            <span className={locked ? "badge badge--locked" : "badge"} role="status">
              {locked
                ? `🔒 Approved · version ${version.number}`
                : `Draft · version ${version.number}`}
            </span>
            {actor.fromPhoto && <span className="badge">From a real photo</span>}
            {!locked && approvedNumber !== undefined && (
              <span className="muted">
                Projects use the approved version {approvedNumber} until you approve this one.
              </span>
            )}
          </p>
        </div>
        <div className="page-header__actions">
          <Button onClick={() => navigate({ screen: "actors" })}>← Actors</Button>
          {locked && (
            <Button
              variant="primary"
              onClick={() => void run(() => newDraft(library.db, actor.id))}
            >
              Change this actor
            </Button>
          )}
        </div>
      </header>

      <Describe {...shoot} />
      <Candidates {...shoot} />
      <Sheet {...shoot} />
      <Test {...shoot} />
      <Approval {...shoot} />

      <section className="panel">
        <div className="field">
          <FieldName hint="actor.notes">Notes (for you; not used for drawing)</FieldName>
          <DraftArea
            aria-label="Notes"
            saveKey={`actor-notes:${actor.id}`}
            value={actor.notes}
            save={(notes) => updateActor(library.db, actor.id, { notes })}
            rows={2}
            grow
          />
        </div>
      </section>
      <button type="button" className="link-button danger-text" onClick={() => void removeActor()}>
        Delete actor
      </button>
    </div>
  );
}

// --- 1. Describe ---------------------------------------------------------------

function Describe(shoot: Shoot) {
  const { actor, version, locked } = shoot;
  const { library, run } = useLibrary();
  const { data: styles } = useQuery(() => listStyleOptions(library.db), [library]);
  const newer =
    version.style &&
    styles?.find((s) => s.styleId === version.style!.styleId && s.version > version.style!.version);

  const set = (patch: Parameters<typeof updateVersion>[2]) =>
    void run(() => updateVersion(library.db, version.id, patch));

  const choice = <T extends string>(
    label: string,
    hint: HintKey,
    value: T,
    options: readonly { value: T; label: string }[],
    onChange: (value: T) => void,
  ) => (
    <div className="field">
      <FieldName hint={hint}>{label}</FieldName>
      <select
        className="dw-select"
        aria-label={label}
        value={value}
        disabled={locked}
        onChange={(e) => onChange(e.target.value as T)}
      >
        {options.map((o) => (
          <option key={o.value} value={o.value}>
            {o.label}
          </option>
        ))}
      </select>
    </div>
  );

  return (
    <section className="panel actor-describe" aria-label="Describe">
      <h2>1. Describe {actor.name}</h2>
      <div className="identity-grid">
        {choice("Age", "actor.age", version.age, AGES, (age) => set({ age }))}
        {choice("Gender", "actor.gender", version.gender, GENDERS, (gender) => set({ gender }))}
        {choice("Body type", "actor.body", version.body, BODIES, (body) => set({ body }))}
        {choice("Height", "actor.height", version.height, HEIGHTS, (height) => set({ height }))}
      </div>
      <div className="field">
        <FieldName hint="actor.face">Face and body: face, hair, skin, build. No clothes.</FieldName>
        <DraftArea
          className="reading"
          aria-label="Face and body"
          disabled={locked}
          saveKey={`actor-face:${version.id}`}
          value={version.face}
          save={(face) => updateVersion(library.db, version.id, { face })}
          placeholder="Short messy black hair, thick eyebrows, warm brown skin, a round face"
          rows={2}
          grow
        />
      </div>
      <div className="field">
        <FieldName hint="actor.features">Must-have features: in every picture</FieldName>
        <DraftInput
          aria-label="Must-have features"
          disabled={locked}
          saveKey={`actor-features:${version.id}`}
          value={version.features}
          save={(features) => updateVersion(library.db, version.id, { features })}
          placeholder="Round glasses, a white chest-length beard"
        />
      </div>
      <div className="field">
        <FieldName hint="actor.look">Look (the actor’s own drawing style)</FieldName>
        {styles && (
          <StylePicker
            label="Look"
            options={styles}
            libraryRoot={library.root}
            current={version.style && { style: version.style, root: library.root }}
            disabled={locked}
            onPick={(style) => void run(() => setActorStyle(library, version.id, style))}
          />
        )}
        {newer && !locked && (
          <TextButton onClick={() => void run(() => setActorStyle(library, version.id, newer))}>
            “{newer.name}” has a newer version. Use it
          </TextButton>
        )}
      </div>
      <ActorPhotos {...shoot} />
    </section>
  );
}

// --- 2. Candidates ---------------------------------------------------------------

function CoverButton({ shoot, picture }: { shoot: Shoot; picture: Candidate }) {
  const cover = shoot.actor.coverImageId === picture.id;
  return (
    <TextButton pressed={cover} disabled={cover} onClick={() => shoot.setCover(picture)}>
      {cover ? "✓ Cover photo" : "Set as cover photo"}
    </TextButton>
  );
}

function Candidates(shoot: Shoot) {
  const { actor, version, locked, pictures, upload, remove, choose } = shoot;
  const { library } = useLibrary();
  const { draw, asking } = useDraw();
  const [choice, setChoice] = useDrawChoice();
  const [count, setCount] = useState(DEFAULT_CANDIDATE_COUNT);
  const [redoing, setRedoing] = useState<Candidate | null>(null);
  // The question whether the outfit's words still fit; `update` gets the new words, or nothing to keep them.
  const [dressing, setDressing] = useState<{
    words: string;
    update: (words?: string) => void;
  } | null>(null);
  const pending = useSlotJobs(version.id, CANDIDATE_SLOT);
  const candidates = inVersionOrder(pictures.filter((p) => p.slot === CANDIDATE_SLOT));
  const photos = photosOf(pictures);
  const cutouts = cutoutsOf(pictures);
  const transform = version.referenceMode === "transform";

  const waiting = () => {
    if (!version.style) return "Choose a look to continue.";
    if (version.referenceMode !== "inspiration" && photos.some((p) => !p.consentAt)) {
      return "Confirm the photos first.";
    }
    if (transform) {
      if (!photos.some((p) => p.role === "front")) {
        return "Upload a photo of the face from the front.";
      }
      return photos.some((p) => !cutouts.has(p.path))
        ? "The photos’ backgrounds are removed first."
        : null;
    }
    return !version.face.trim() && !version.features.trim() && !photos.length
      ? "Describe the face and body, or upload a photo."
      : null;
  };
  const blocked = waiting();

  /** "Pick as master": a changed picture, or one drawn in other clothes, may need other outfit words. */
  const pick = (picture: Candidate) => {
    const made = lineage(picture);
    const worn = outfitOf(picture, pictures);
    const differs = worn !== null && !sameOutfit(worn, outfitWords(version));
    const changed = !!made.mode && !!made.instruction && !(made.outfitSet && !differs);
    if (!changed && !differs) return choose(picture);
    setDressing({
      words: changed ? outfitFromInstruction(made.instruction!) : worn!,
      update: (words) => choose(picture, words),
    });
  };

  const redo = (picture: Candidate, instruction: string, mode: RedoMode) => {
    const send = (outfit?: string) =>
      void draw((c) =>
        actorRedoJobs(c, version.id, {
          candidateId: picture.candidateId,
          instruction,
          mode,
          outfit,
        }),
      );
    // A quick edit of the master picture itself may change what it wears.
    if (!picture.chosen || mode !== "edit" || !instruction) return send();
    setDressing({ words: outfitFromInstruction(instruction), update: send });
  };

  return (
    <section className="panel actor-step" aria-label="Candidates">
      <h2>{transform ? "2. Transform" : "2. Candidates"}</h2>
      <p className="muted">
        {transform
          ? `${TRANSFORM_COUNT} versions of the person in your look. Pick the one that is ${actor.name}.`
          : `Draw a few, then pick the one that is ${actor.name}.`}
      </p>
      <Outfit {...shoot} />
      {!locked && (
        <div className="row">
          {!transform && (
            <>
              <Pills
                label="How many candidates"
                value={count}
                options={CANDIDATE_COUNTS.map((n) => ({ value: n, label: String(n) }))}
                onChange={setCount}
              />
              <Info hint="actor.count" />
            </>
          )}
          <DrawButton
            choice={choice}
            onChoice={setChoice}
            label={
              transform
                ? `Transform: ${TRANSFORM_COUNT} versions`
                : `Draw ${count} ${count === 1 ? "candidate" : "candidates"}`
            }
            blocked={asking ? "Preparing…" : blocked}
            onDraw={() => void draw((c) => actorCandidateJobs(c, version.id, count))}
            onUpload={() => upload(CANDIDATE_SLOT)}
          />
        </div>
      )}
      {candidates.length === 0 && pending.length === 0 ? (
        <p className="muted">
          {transform
            ? "No versions yet. Press Transform, or upload your own picture."
            : "No candidates yet. Draw some, or upload your own picture."}
        </p>
      ) : (
        <div className="picture-grid">
          {candidates.map((picture, i) => (
            <PictureCard
              key={picture.candidateId}
              root={library.root}
              picture={picture}
              alt={`Candidate ${i + 1}`}
              selected={picture.chosen}
              note={
                <>
                  <Version picture={picture} />
                  <EndedNotes ended={pending.filter((job) => job.of === picture.candidateId)} />
                </>
              }
            >
              {picture.chosen ? (
                <strong className="accent-text">✓ Master picture</strong>
              ) : (
                !locked && <TextButton onClick={() => pick(picture)}>Pick as master</TextButton>
              )}
              {!locked && choice !== "upload" && (
                <TextButton onClick={() => setRedoing(picture)}>Redo</TextButton>
              )}
              <CoverButton shoot={shoot} picture={picture} />
              {!locked && (
                <TextButton danger onClick={() => remove(picture)}>
                  Delete
                </TextButton>
              )}
            </PictureCard>
          ))}
          <PendingCards ownerId={version.id} slot={CANDIDATE_SLOT} />
        </div>
      )}
      {redoing && (
        <RedoDialog
          title="Redo this candidate"
          onClose={() => setRedoing(null)}
          onRedo={(instruction, mode) => redo(redoing, instruction, mode)}
        />
      )}
      {dressing && (
        <OutfitDialog
          current={version.outfit === "grey" ? "Grey basics" : outfitWords(version)}
          words={dressing.words}
          onAnswer={(answer) => {
            setDressing(null);
            if (answer) dressing.update(answer.words);
          }}
        />
      )}
    </section>
  );
}

/** What the actor wears in the photoshoot: chosen before the candidates, settled once the sheet shows it. */
function Outfit({ version, locked, pictures }: Shoot) {
  const { library, run } = useLibrary();
  const settled = outfitLocked(pictures);
  const fixed = locked || settled;
  return (
    <div className="field">
      <FieldName hint="actor.outfit">Outfit for the photoshoot</FieldName>
      <div className="row">
        <Pills
          label="Outfit"
          value={version.outfit}
          options={OUTFITS.map((o) => ({ ...o }))}
          onChange={(outfit) =>
            !fixed && void run(() => updateVersion(library.db, version.id, { outfit }))
          }
        />
        {settled && !locked && (
          <span className="muted">
            Settled: the sheet already shows it. To change it, pick or edit the master picture.
          </span>
        )}
      </div>
      {version.outfit === "custom" && (
        <DraftInput
          aria-label="Custom outfit"
          disabled={fixed}
          saveKey={`actor-outfit:${version.id}`}
          value={version.outfitText}
          save={(outfitText) => updateVersion(library.db, version.id, { outfitText })}
          placeholder="A dark blue suit with a white shirt and black shoes"
        />
      )}
    </div>
  );
}

/** What a new version was made with. */
function Version({ picture }: { picture: Candidate }) {
  const label = lineageLabel(lineage(picture));
  return label ? <span className="muted">New version · {label}</span> : null;
}

// --- 3. Sheet and 4. Consistency test ----------------------------------------------

/** One tile of the sheet or the test: its picture, a new version waiting beside it, and the pictures it had before. */
function TileCard(props: { shoot: Shoot; tile: Tile; choice: DrawChoice; test?: boolean }) {
  const { shoot, tile } = props;
  const { version, locked, pictures, upload, remove, choose } = shoot;
  const { library, run } = useLibrary();
  const { draw, asking } = useDraw();
  const [redoing, setRedoing] = useState(false);
  const pending = useSlotJobs(version.id, tile.slot);
  const mine = pictures.filter((p) => p.slot === tile.slot);
  const picture = mine.find((p) => p.chosen) ?? null;
  const fresh = !locked ? mine.filter((p) => !p.chosen && lineage(p).fresh).at(-1) : undefined;
  const others = mine.filter((p) => p !== picture && p !== fresh);
  const expression = EXPRESSION_TILES.includes(tile);
  const base = pictures.find(
    (p) => p.slot === (expression ? CLOSEUP_SLOT : CANDIDATE_SLOT) && p.chosen,
  );
  const upl = props.choice === "upload";
  const source = picture && lineage(picture).source;
  const outdated = expression && source && base && source !== base.path;
  const words = outfitWords(version);
  const oldOutfit = !locked && !!picture && showsOldOutfit(picture, pictures, words);
  // An expression is made from the close-up, which has to show the new outfit first.
  const closeupFirst = expression && !!base && showsOldOutfit(base, pictures, words);
  const busy = pending.some(isActive);

  if (pending.length && !picture) return <PendingCards ownerId={version.id} slot={tile.slot} />;

  const mark = (value: "ok" | "not_ok") =>
    picture &&
    void run(() =>
      markTestPose(
        library.db,
        version.id,
        picture.candidateId,
        picture.mark === value ? "" : value,
      ),
    );

  const card = (
    <PictureCard
      root={library.root}
      picture={picture}
      title={fresh ? `${tile.label}: in use` : tile.label}
      alt={tile.label}
      note={
        <>
          {picture && <Version picture={picture} />}
          {outdated && <span className="muted">From an earlier close-up</span>}
          {oldOutfit && (
            <span className="old-outfit">
              <span className="badge badge--old">Old outfit</span>{" "}
              <button
                type="button"
                className="small-button"
                disabled={!base || closeupFirst || asking || busy || upl}
                title={
                  closeupFirst ? "Redraw the close-up portrait first" : "Draw it in the new outfit"
                }
                onClick={() => void draw((c) => actorViewJobs(c, version.id, [tile.slot]))}
              >
                Redraw
              </button>
              {closeupFirst && <span className="muted"> after the close-up</span>}
            </span>
          )}
          {others.length > 0 && !locked && (
            <div className="alternatives" aria-label="Other pictures for this tile">
              {others.map((other) => (
                <button
                  key={other.candidateId}
                  type="button"
                  title={`Use this one${lineageLabel(lineage(other)) ? ` (${lineageLabel(lineage(other))})` : ""}`}
                  aria-label={`Use this one for ${tile.label}`}
                  onClick={() => choose(other)}
                >
                  <Picture root={library.root} path={other.path} alt="" />
                </button>
              ))}
            </div>
          )}
          {pending.filter(isActive).map((job) => (
            <JobRow key={job.id} job={job} />
          ))}
          <EndedNotes ended={pending} />
        </>
      }
    >
      {props.test && picture && (
        <div
          className="verdict"
          role="group"
          aria-label={`Is ${tile.label} still the same person?`}
        >
          <button
            type="button"
            className="toggle-chip"
            disabled={locked}
            aria-pressed={picture.mark === "ok"}
            onClick={() => mark("ok")}
          >
            OK
          </button>
          <button
            type="button"
            className="toggle-chip toggle-chip--no"
            disabled={locked}
            aria-pressed={picture.mark === "not_ok"}
            onClick={() => mark("not_ok")}
          >
            Not OK
          </button>
        </div>
      )}
      {!locked && (
        <>
          {!upl && picture && (
            <TextButton disabled={asking} onClick={() => setRedoing(true)}>
              Redo
            </TextButton>
          )}
          {!upl && !picture && (
            <TextButton
              disabled={!base || asking}
              title={
                base
                  ? undefined
                  : expression
                    ? "Draw the close-up portrait first"
                    : "Pick a master picture first"
              }
              onClick={() => void draw((c) => actorViewJobs(c, version.id, [tile.slot]))}
            >
              Draw
            </TextButton>
          )}
          <TextButton onClick={() => upload(tile.slot)}>Upload</TextButton>
          {picture && (
            <TextButton danger onClick={() => remove(picture)}>
              Delete
            </TextButton>
          )}
        </>
      )}
      {picture && <CoverButton shoot={shoot} picture={picture} />}
    </PictureCard>
  );

  return (
    <>
      {fresh && picture ? (
        <div className="versions" role="group" aria-label={`${tile.label}: two versions`}>
          {card}
          <PictureCard
            root={library.root}
            picture={fresh}
            title={`${tile.label}: new version`}
            alt={`${tile.label}, new version`}
            selected
            note={<Version picture={fresh} />}
          >
            <TextButton onClick={() => choose(fresh)}>Use the new one</TextButton>
            <TextButton
              onClick={() =>
                void run(() => keepCurrentPicture(library.db, version.id, fresh.candidateId))
              }
            >
              Keep the old one
            </TextButton>
            <TextButton danger onClick={() => remove(fresh)}>
              Delete
            </TextButton>
          </PictureCard>
        </div>
      ) : (
        card
      )}
      {redoing && picture && (
        <RedoDialog
          title={`Redo: ${tile.label}`}
          redrawNote={
            expression
              ? "Makes the expression again from the close-up portrait, with your instruction added."
              : undefined
          }
          onClose={() => setRedoing(false)}
          onRedo={(instruction, mode) =>
            void draw((c) =>
              actorRedoJobs(c, version.id, {
                candidateId: picture.candidateId,
                instruction,
                mode,
              }),
            )
          }
        />
      )}
    </>
  );
}

function TileSection(props: {
  shoot: Shoot;
  title: string;
  hint: string;
  tiles: readonly Tile[];
  /** The slot whose chosen picture the tiles are made from, and what to say while there is none. */
  from: { slot: string; missing: string };
  button: (missing: number) => string;
  test?: boolean;
}) {
  const { shoot, tiles } = props;
  const { version, locked, pictures } = shoot;
  const { draw, asking } = useDraw();
  const [choice, setChoice] = useDrawChoice();
  const queued = useJobs().jobs.filter((j) => j.status === "waiting" || j.status === "running");
  const source = pictures.some((p) => p.slot === props.from.slot && p.chosen);
  const missing = tiles.filter(
    (t) =>
      !pictures.some((p) => p.slot === t.slot && p.chosen) &&
      !queued.some((j) => j.subject === jobSubject(version.id, t.slot)),
  );
  return (
    <section className="panel actor-step" aria-label={props.title}>
      <h2>{props.title}</h2>
      <p className="muted">{props.hint}</p>
      {!locked && (
        <DrawButton
          choice={choice}
          onChoice={setChoice}
          label={props.button(missing.length)}
          blocked={
            !source
              ? props.from.missing
              : asking
                ? "Preparing…"
                : missing.length === 0
                  ? "Every tile has a picture. Use “Redo” on a tile for another."
                  : null
          }
          onDraw={() =>
            void draw((c) =>
              actorViewJobs(
                c,
                version.id,
                missing.map((t) => t.slot),
              ),
            )
          }
        />
      )}
      <div className="picture-grid">
        {tiles.map((tile) => (
          <TileCard key={tile.slot} shoot={shoot} tile={tile} choice={choice} test={props.test} />
        ))}
      </div>
    </section>
  );
}

const allOrMissing = (total: number, missing: number, all: string) =>
  missing === total || missing === 0 ? all : `Draw the ${missing} missing`;

const Sheet = (shoot: Shoot) => (
  <>
    <TileSection
      shoot={shoot}
      title="3. Sheet: views"
      hint="The same actor from every side. Redo, delete or upload any tile."
      tiles={VIEW_TILES}
      from={{ slot: CANDIDATE_SLOT, missing: "Pick a master picture first." }}
      button={(n) => allOrMissing(VIEW_TILES.length, n, "Draw the views")}
    />
    <TileSection
      shoot={shoot}
      title="3. Sheet: expressions"
      hint="Made by editing the close-up portrait, so that everything else about the actor stays. Check the close-up first."
      tiles={EXPRESSION_TILES}
      from={{ slot: CLOSEUP_SLOT, missing: "Draw or choose the close-up portrait first." }}
      button={(n) =>
        allOrMissing(EXPRESSION_TILES.length, n, "Draw the expressions from the close-up")
      }
    />
  </>
);

const Test = (shoot: Shoot) => (
  <TileSection
    shoot={shoot}
    title="4. Consistency test"
    hint="Four new poses. Mark each one OK if it is clearly still the same actor."
    tiles={TEST_TILES}
    from={{ slot: CANDIDATE_SLOT, missing: "Pick a master picture first." }}
    button={(n) => allOrMissing(TEST_TILES.length, n, "Draw the 4 test poses")}
    test
  />
);

// --- 5. Approve ----------------------------------------------------------------

function Approval({ version, locked, pictures }: Shoot) {
  const { library, run, toast } = useLibrary();
  const { missing } = readiness(pictures, outfitWords(version));
  const todo = [...(version.style ? [] : ["Choose a look."]), ...missing];
  const approve = async () => {
    const done = await run(async () => {
      await approveVersion(library.db, version.id);
      return true;
    });
    if (done) toast("Actor approved");
  };
  return (
    <section className="panel actor-step" aria-label="Approve">
      <h2>5. Approve</h2>
      {locked ? (
        <p>
          Version {version.number} is approved and locked. “Change this actor” starts a new version;
          this one stays as it is.
        </p>
      ) : (
        <>
          {todo.length > 0 ? (
            <ul className="todo">
              {todo.map((line) => (
                <li key={line}>{line}</li>
              ))}
            </ul>
          ) : (
            <p>
              Everything is there. Approving locks these pictures as{" "}
              {version.number === 1 ? "the actor" : "the new version"}.
            </p>
          )}
          <Button variant="primary" disabled={todo.length > 0} onClick={() => void approve()}>
            Approve actor
          </Button>
        </>
      )}
    </section>
  );
}
