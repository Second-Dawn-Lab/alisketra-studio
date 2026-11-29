// The seam for image engines. ComfyUI is the first (engines/comfy), a fake one serves the tests (engines/fake.ts);
// cloud or upload-only engines fit behind the same interface.

/**
 * What a picture is made from: words only; words with pictures of the thing to draw; a change to one picture; words
 * with pictures that only show the drawing style; or a photo whose background is taken away (at its own shape).
 */
export type ImageKind = "text-to-image" | "sheet" | "edit" | "style" | "cutout";

/** A picture inside a workspace (a project folder or the actor library). */
export interface ImageSource {
  root: string;
  /** Relative to the workspace, "assets/…". */
  path: string;
}

export interface ImageRequest {
  kind: ImageKind;
  prompt: string;
  seed: number;
  width: number;
  height: number;
  /** Reference pictures; for "edit" the first one is the picture being changed. */
  references: ImageSource[];
}

/** What is stored with every generated picture. */
export interface ImageMetadata {
  prompt: string;
  seed: number;
  /** Which engine drew it ("comfyui"). */
  engine: string;
  /** The model's name as people know it, for the badge on the picture. */
  modelLabel: string;
  /** The exact model files. */
  model: string;
  workflow: ImageKind;
  workflowVersion: number;
  references: string[];
  seconds: number;
}

export interface RunContext {
  signal: AbortSignal;
  /** `fraction` is 0 to 1, or `null` while it cannot be told. */
  progress(fraction: number | null, note: string): void;
}

export interface ImageEngine {
  /** Called once before a batch, for work its pictures share (reading all prompts while the text model is loaded). */
  prepare(requests: ImageRequest[], context: RunContext): Promise<void>;
  /** Draws one picture into `target`. */
  generate(request: ImageRequest, target: ImageSource, context: RunContext): Promise<ImageMetadata>;
  /** Frees the models' memory after a batch. */
  release(): Promise<void>;
}

export type ProblemKind =
  /** The engine does not answer (not started, stopped, wrong address). */
  | "unreachable"
  /** A model or custom node is not installed. */
  | "missing"
  /** It ran out of memory. */
  | "memory"
  /** Anything else that went wrong while drawing. */
  | "failed"
  | "cancelled";

/** An error whose message is a sentence for the user. Technical detail never reaches the screen. */
export class EngineError extends Error {
  kind: ProblemKind;
  detail: string;
  /** Trying again by itself is pointless: the user has to do or allow something. */
  needsUser = false;
  /** Another ComfyUI that holds the port; with the user's agreement it can be ended. */
  blockedPid?: number;

  constructor(kind: ProblemKind, message: string, detail = "") {
    super(message);
    this.name = "EngineError";
    this.kind = kind;
    this.detail = detail;
  }
}

export const cancelled = () => new EngineError("cancelled", "Cancelled.");

// --- Storyboard shots -------------------------------------------------------

/** Shot pictures are generated from v0.3 on; until then "Upload" is the only way to give a shot a picture. */
export const SHOTS_COMING_MESSAGE = "Coming in v0.3";
