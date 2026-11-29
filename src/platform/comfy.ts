// ComfyUI through the Rust side: the web view itself never connects anywhere.

import { Channel, invoke } from "@tauri-apps/api/core";
import type { ComfyEvent, ComfyOutput, ComfyTransport } from "../data/engines/comfy/engine.ts";
import type { Inspection, ServerPort } from "../data/engines/comfy/supervisor.ts";
import type { ComfySettings } from "../data/settings.ts";

/** `folder` is the ComfyUI folder of the settings, which helps to find the copies ComfyUI keeps. */
export function comfyTransport(address: string, folder = ""): ComfyTransport {
  return {
    get: (path) => invoke("comfy_get", { address, path }),
    post: async (path, body) => {
      await invoke("comfy_post", { address, path, body });
    },
    upload: (source, name) =>
      invoke("comfy_upload", { address, root: source.root, path: source.path, name }),
    run: (graph, promptId, onEvent) => {
      const channel = new Channel<ComfyEvent>();
      channel.onmessage = onEvent;
      return invoke<ComfyOutput[]>("comfy_run", { address, graph, promptId, onEvent: channel });
    },
    cancel: (promptId) => invoke("comfy_cancel", { address, promptId }),
    download: (output, target) =>
      invoke("comfy_download", { address, output, root: target.root, target: target.path }),
    discard: (file, kept) =>
      invoke("comfy_discard", { address, folder, file, root: kept.root, path: kept.path }),
  };
}

/** The extra_model_paths.yaml inside or next to a ComfyUI folder, or `null`. */
export const findModelPaths = (folder: string) =>
  invoke<string | null>("comfy_find_model_paths", { folder });

export interface ServerStatus {
  /** Of the ComfyUI this run of the app started. */
  state: "off" | "running" | "exited";
  log: string;
}

export const serverStatus = () => invoke<ServerStatus>("comfy_server_status");

/** Starting, stopping and looking at the ComfyUI on this computer, for these settings. */
export function serverPort(settings: ComfySettings): ServerPort {
  const { address, folder } = settings;
  return {
    answers: () =>
      comfyTransport(address)
        .get("/system_stats")
        .then(
          () => true,
          () => false,
        ),
    inspect: () => invoke<Inspection>("comfy_server_inspect", { folder, address }),
    status: async () => (await serverStatus()).state,
    start: () =>
      invoke("comfy_server_start", {
        folder,
        address,
        modelPaths: settings.modelPathsFile,
        options: settings.startOptions,
      }),
    stop: () => invoke<boolean>("comfy_server_stop", { folder, address }),
    stopOther: (pid) => invoke("comfy_server_stop_other", { folder, address, pid }),
    canStart: () => folder.trim() !== "",
  };
}
