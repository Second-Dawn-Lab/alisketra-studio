// The seam for narration (text to speech). Not implemented in v0.1: the Voice tab explains this.
// A real engine renders one audio file per shot into assets/audio/ and stores its relative path in a new column
// (append a migration step in ../schema.ts).

export interface Voice {
  id: string;
  name: string;
  language: string;
}

export interface VoiceEngine {
  voices(): Promise<Voice[]>;
  /** Returns the narration for `line` as audio bytes. */
  speak(line: string, voiceId: string): Promise<Uint8Array>;
}

export const voiceEngine: VoiceEngine | null = null;
