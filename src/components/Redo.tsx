// "Redo": asks what should change, picks quick edit or redraw to suit it, says which, and lets the user switch. The
// new version appears next to the old one.

import { Button, Dialog } from "@seconddawn/ui";
import { useState } from "react";
import { REDO_MODES, suggestRedoMode, type RedoMode } from "../data/redo.ts";
import { Pills } from "./common.tsx";
import { FieldName } from "./Info.tsx";

export function RedoDialog(props: {
  title: string;
  /** What "Redraw" means for this picture, where it needs saying. */
  redrawNote?: string;
  onClose: () => void;
  onRedo: (instruction: string, mode: RedoMode) => void;
}) {
  const [instruction, setInstruction] = useState("");
  const [picked, setPicked] = useState<RedoMode | null>(null);
  const empty = !instruction.trim();
  const suggested = suggestRedoMode(instruction);
  // Without an instruction there is nothing to edit.
  const mode: RedoMode = empty ? "redraw" : (picked ?? suggested);
  const chosen = REDO_MODES.find((m) => m.value === mode)!;
  const note = mode === "redraw" && props.redrawNote ? props.redrawNote : chosen.description;

  const redo = () => {
    props.onRedo(instruction.trim(), mode);
    props.onClose();
  };

  return (
    <Dialog
      open
      title={props.title}
      onClose={props.onClose}
      footer={
        <>
          <Button onClick={props.onClose}>Cancel</Button>
          <Button variant="primary" onClick={redo}>
            {mode === "edit" ? "Edit it" : "Redraw it"}
          </Button>
        </>
      }
    >
      <div className="redo">
        <div className="field">
          <FieldName hint="redo.change">What should change? (optional)</FieldName>
          <textarea
            aria-label="What should change?"
            autoFocus
            rows={2}
            value={instruction}
            placeholder="Add round glasses"
            onChange={(e) => setInstruction(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === "Enter" && !e.shiftKey && !e.nativeEvent.isComposing) {
                e.preventDefault();
                redo();
              }
            }}
          />
        </div>
        <div className="field">
          <FieldName hint="redo.mode">How</FieldName>
          {empty ? (
            <p>Redraw: another try, since there is nothing to change.</p>
          ) : (
            <>
              <Pills
                label="How to redo"
                value={mode}
                options={REDO_MODES.map((m) => ({ value: m.value, label: m.label }))}
                onChange={setPicked}
              />
              <p role="status">
                <strong>
                  {mode === suggested ? "Picked for you" : "Your choice"}: {chosen.label}.
                </strong>{" "}
                {note}
              </p>
            </>
          )}
        </div>
        <p className="muted">
          The new version appears next to the old one. Nothing is overwritten.
        </p>
      </div>
    </Dialog>
  );
}
