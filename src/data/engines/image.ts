// The seam for image engines (ComfyUI, a cloud API). v0.1 has none; "Upload" is the only way to give a shot a picture.
// A real engine writes its result into the project's assets folder and calls uploadShotImage with that file.

import type { ArtistChoice } from "../settings.ts";
import type { Place, Shot } from "../types.ts";

export interface ShotImageRequest {
  shot: Shot;
  place: Place | null;
  /** Reference pictures, relative to the project folder. */
  references: string[];
}

export type ShotImageResult = { ok: true; imageFile: string } | { ok: false; message: string };

export interface ImageEngine {
  generate(request: ShotImageRequest): Promise<ShotImageResult>;
  fix(request: ShotImageRequest, instruction: string): Promise<ShotImageResult>;
}

export const NO_IMAGE_ENGINE_MESSAGE = "Coming soon: connect an image engine in Settings";

const notConnected: ImageEngine = {
  generate: async () => ({ ok: false, message: NO_IMAGE_ENGINE_MESSAGE }),
  fix: async () => ({ ok: false, message: NO_IMAGE_ENGINE_MESSAGE }),
};

/** The engine for the "Who draws?" setting. Return a real one here once it exists. */
export function imageEngineFor(choice: ArtistChoice): ImageEngine {
  void choice;
  return notConnected;
}
