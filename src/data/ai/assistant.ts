// The seam for a real writing assistant. v0.1 has none: it answers "AI not connected yet".

import type { AiContext, AiScreen } from "./context.ts";

export interface AssistantRequest {
  message: string;
  model: string;
  context: AiContext;
}

export interface Assistant {
  send(request: AssistantRequest): Promise<{ text: string }>;
}

export const NOT_CONNECTED_REPLY = "AI not connected yet";

export const notConnectedAssistant: Assistant = {
  async send() {
    return { text: NOT_CONNECTED_REPLY };
  },
};

export const CHAT_MODELS = [
  { value: "claude", label: "Claude Code" },
  { value: "codex", label: "Codex" },
  { value: "local", label: "Local model" },
  { value: "api", label: "API key" },
  { value: "manual", label: "Copy-paste" },
] as const;

/** The quick-action chips under the chat, for each screen. */
export function quickActions(screen: AiScreen): string[] {
  if (screen.screen === "episode") {
    if (screen.shotId) return ["Fix this shot", "Make it more tense", "Check against place facts"];
    switch (screen.tab) {
      case "story":
        return ["Help me write", "Tighten to length", "End on a stronger hook"];
      case "script":
        return ["Complete the script", "Check continuity"];
      case "storyboard":
        return ["Suggest shots from the script", "Check continuity"];
      case "voice":
        return ["Suggest a narrator", "Check pacing"];
      case "preview":
        return ["Check pacing", "Suggest a title"];
    }
  }
  switch (screen.screen) {
    case "season":
      return ["Outline the next episode", "Find plot holes"];
    case "season-story":
      return ["Sharpen the premise", "Create episode outlines"];
    case "styles":
      return ["Suggest a style"];
    case "style":
      return ["Sharpen the style prompt", "Suggest a palette"];
    case "actors":
      return ["Find missing characters"];
    case "actor":
      return ["Describe this actor", "Match the story"];
    case "cast":
      return ["Describe this cast", "Find missing characters"];
    case "places":
      return ["Add facts from the script", "Check place facts"];
    case "props":
      return ["List the props in the script"];
    case "sandbox":
      return ["Suggest something to try"];
    case "bible":
      return ["Find contradictions", "Add facts from the story"];
  }
}
