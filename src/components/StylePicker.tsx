// Picking a style: a drop-down with the presets and the user's saved styles, and a "Hint" that shows what to expect.

import { Button, Dialog } from "@seconddawn/ui";
import { useState } from "react";
import type { StyleSnapshot } from "../data/repo/styles.ts";
import { Picture } from "./common.tsx";
import { presetBoard } from "./presetBoards.ts";

/** A style's board: its own, else the bundled one of the preset it is, or was copied from. */
export function StyleBoard({ root, style }: { root: string; style: StyleSnapshot }) {
  const bundled = presetBoard(style.preset);
  return (
    <div className="style-board">
      {style.board ? (
        <Picture root={root} path={style.board} alt={`Style board of ${style.name}`} />
      ) : bundled ? (
        <img src={bundled} alt={`Style board of ${style.name}`} draggable={false} loading="lazy" />
      ) : (
        <span className="muted">No style board yet</span>
      )}
    </div>
  );
}

/** What to expect from a style: its board and description. The others can be looked at too, and picked. */
export function StyleHint(props: {
  /** The folder of each style's pictures goes with it. */
  styles: { style: StyleSnapshot; root: string }[];
  /** The one shown first. */
  start: string;
  /** Offers "Use this style" for another one than `start`. */
  onPick?: (style: StyleSnapshot) => void;
  onClose: () => void;
}) {
  const [shown, setShown] = useState(props.start);
  const found = props.styles.find((s) => s.style.styleId === shown) ?? props.styles[0];
  const { style, root } = found;
  const borrowed = !style.board && style.preset && style.preset !== style.styleId;
  const pick = props.onPick;
  return (
    <Dialog
      open
      title={style.name}
      onClose={props.onClose}
      footer={
        <>
          <Button autoFocus onClick={props.onClose}>
            Close
          </Button>
          {pick && style.styleId !== props.start && (
            <Button
              variant="primary"
              onClick={() => {
                pick(style);
                props.onClose();
              }}
            >
              Use this style
            </Button>
          )}
        </>
      }
    >
      <StyleBoard root={root} style={style} />
      <p>{style.description}</p>
      {borrowed && (
        <p className="muted">
          This board belongs to the style it was copied from. Test the style to see its own.
        </p>
      )}
      {props.styles.length > 1 && (
        <div className="chips" aria-label="Look at another style">
          {props.styles.map((s) => (
            <button
              key={s.style.styleId}
              type="button"
              className="toggle-chip"
              aria-pressed={s.style.styleId === style.styleId}
              onClick={() => setShown(s.style.styleId)}
            >
              {s.style.name}
            </button>
          ))}
        </div>
      )}
    </Dialog>
  );
}

export function StylePicker(props: {
  label: string;
  /** The presets and the saved styles of the library. */
  options: StyleSnapshot[];
  /** The library's folder, where the options' pictures are. */
  libraryRoot: string;
  /** The copy in use, and the folder its pictures are in. */
  current: { style: StyleSnapshot; root: string } | null;
  onPick: (style: StyleSnapshot) => void;
  disabled?: boolean;
}) {
  const [hint, setHint] = useState(false);
  const { current } = props;
  // A style that was deleted from the library stays where it was picked.
  const gone = current && !props.options.some((o) => o.styleId === current.style.styleId);
  // The copy in use is shown as it is; the others as the library has them now.
  const hints = [
    ...(gone ? [current] : []),
    ...props.options.map((o) =>
      current && o.styleId === current.style.styleId
        ? current
        : { style: o, root: props.libraryRoot },
    ),
  ];
  return (
    <div className="row">
      <select
        className="dw-select"
        aria-label={props.label}
        disabled={props.disabled}
        value={current?.style.styleId ?? ""}
        onChange={(e) => {
          const picked = props.options.find((o) => o.styleId === e.target.value);
          if (picked) props.onPick(picked);
        }}
      >
        {!current && <option value="">Choose a style…</option>}
        <optgroup label="Built in">
          {props.options
            .filter((o) => o.styleId.startsWith("preset:"))
            .map((o) => (
              <option key={o.styleId} value={o.styleId}>
                {o.name}
              </option>
            ))}
        </optgroup>
        {(gone || props.options.some((o) => !o.styleId.startsWith("preset:"))) && (
          <optgroup label="Your styles">
            {gone && <option value={current.style.styleId}>{current.style.name}</option>}
            {props.options
              .filter((o) => !o.styleId.startsWith("preset:"))
              .map((o) => (
                <option key={o.styleId} value={o.styleId}>
                  {o.name}
                </option>
              ))}
          </optgroup>
        )}
      </select>
      <button
        type="button"
        className="small-button"
        disabled={hints.length === 0}
        title="See what the styles look like"
        onClick={() => setHint(true)}
      >
        Hint
      </button>
      {hint && (
        <StyleHint
          styles={hints}
          start={current?.style.styleId ?? hints[0].style.styleId}
          onPick={props.disabled ? undefined : props.onPick}
          onClose={() => setHint(false)}
        />
      )}
    </div>
  );
}
