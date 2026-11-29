// Choosing who draws, right where a picture is asked for: "Draw with: ComfyUI (this PC)". Settings only holds the
// usual choice. "Upload" turns the draw button into an upload button.

import { Button } from "@seconddawn/ui";
import { useState } from "react";
import { useApp, useLibrary } from "../app/context.ts";
import { engineFor, jobs, tracked, useEngine } from "../app/studio.ts";
import { ENGINE_MESSAGES } from "../data/engines/comfy/supervisor.ts";
import type { JobSpec } from "../data/jobs/queue.ts";
import type { GenerationContext } from "../data/services/generate.ts";
import { EngineChip } from "./Studio.tsx";
import { Info } from "./Info.tsx";

export type DrawChoice = "comfy" | "cloud" | "upload";

const THIS_COMPUTER = navigator.userAgent.includes("Mac") ? "this Mac" : "this PC";

/** The choice for one part of a screen; it starts as the one in Settings. */
export function useDrawChoice() {
  const { settings } = useApp();
  return useState<DrawChoice>(settings.artist === "upload" ? "upload" : "comfy");
}

export function DrawWith(props: { value: DrawChoice; onChange: (value: DrawChoice) => void }) {
  return (
    <span className="draw-with">
      <span>Draw with:</span>
      <select
        aria-label="Draw with"
        className="dw-select dw-select--small"
        value={props.value}
        onChange={(e) => props.onChange(e.target.value as DrawChoice)}
      >
        <option value="comfy">ComfyUI ({THIS_COMPUTER})</option>
        <option value="cloud" disabled>
          Cloud API (coming soon)
        </option>
        <option value="upload">Upload</option>
      </select>
      <Info hint="draw.with" />
    </span>
  );
}

/** Puts drawings into the queue; their pictures appear on screen as they arrive. */
export function useDraw() {
  const { settings, saver, run, library } = useLibrary();
  const [asking, setAsking] = useState(false);
  const draw = async (make: (context: GenerationContext) => Promise<JobSpec[]>) => {
    setAsking(true);
    const specs = await run(() =>
      make({
        engine: tracked(engineFor(settings)),
        library,
        // Through the save queue, so that screens refresh when a picture arrives.
        commit: (write) => saver.now(write),
      }),
    );
    if (specs) jobs.add(specs);
    setAsking(false);
  };
  return { draw, asking };
}

/** A "Draw …" button with its "Draw with" choice. */
export function DrawButton(props: {
  choice: DrawChoice;
  onChoice: (choice: DrawChoice) => void;
  label: string;
  onDraw: () => void;
  /** What "Upload" does here; without it there is nothing to upload at once. */
  onUpload?: () => void;
  uploadLabel?: string;
  /** Why nothing can be drawn yet, shown next to the button. */
  blocked?: string | null;
  primary?: boolean;
}) {
  const { settings } = useApp();
  const engine = useEngine();
  const upload = props.choice === "upload";
  // An engine that is off is started by drawing; without its folder the app cannot do that.
  const unknown =
    engine.state === "off" && !settings.comfy.folder.trim()
      ? "Choose the ComfyUI folder in Settings to draw."
      : null;
  const blocked = props.blocked ?? unknown;
  const disabled = upload ? !props.onUpload : !!blocked;
  return (
    <div className="draw-button">
      <DrawWith value={props.choice} onChange={props.onChoice} />
      <Button
        variant={props.primary === false ? "default" : "primary"}
        disabled={disabled}
        onClick={upload ? props.onUpload : props.onDraw}
      >
        {upload ? (props.uploadLabel ?? "Upload picture…") : props.label}
      </Button>
      {!upload && <EngineChip />}
      {upload && !props.onUpload && (
        <span className="muted">Upload each picture on its own tile.</span>
      )}
      {!upload && blocked && <span className="muted">{blocked}</span>}
      {!upload && !blocked && engine.state === "warming" && (
        <span className="muted">{ENGINE_MESSAGES.warming}</span>
      )}
      {!upload && engine.problem && <span className="danger-text">{engine.problem}</span>}
    </div>
  );
}
