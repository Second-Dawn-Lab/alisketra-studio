// ComfyUI as an image engine. It never talks to the network itself: a ComfyTransport does (the app's is in Rust).

import { newId } from "../../util.ts";
import {
  cancelled,
  EngineError,
  type ImageEngine,
  type ImageMetadata,
  type ImageRequest,
  type ImageSource,
  type RunContext,
} from "../image.ts";
import {
  buildGraph,
  encodePass,
  requiredNodeClasses,
  type Graph,
  type ModelFiles,
} from "./workflows.ts";

export interface ComfyOutput {
  filename: string;
  subfolder: string;
  type: string;
}

/** A progress message from ComfyUI while a job runs. */
export interface ComfyEvent {
  type: string;
  node?: string | null;
  value?: number;
  max?: number;
}

/**
 * What a transport throws: where it went wrong, and ComfyUI's own words for the log.
 * "unreachable": no answer. "rejected": ComfyUI refused the job. "failed": the job started and failed.
 */
export interface TransportFailure {
  kind: "unreachable" | "rejected" | "failed" | "cancelled" | "setup";
  message: string;
  detail?: unknown;
}

export interface ComfyTransport {
  get(path: string): Promise<unknown>;
  post(path: string, body: unknown): Promise<void>;
  /** Copies a picture into ComfyUI's input folder and returns the name to load it by. */
  upload(source: ImageSource, name: string): Promise<string>;
  run(graph: Graph, promptId: string, onEvent: (event: ComfyEvent) => void): Promise<ComfyOutput[]>;
  cancel(promptId: string): Promise<void>;
  download(output: ComfyOutput, target: ImageSource): Promise<void>;
  /**
   * Removes ComfyUI's copy of a picture the app has safely: `kept` is the app's own file with the same content.
   * Only files the app made are ever removed. Resolves to whether one was.
   */
  discard(file: ComfyOutput, kept: ImageSource): Promise<boolean>;
}

// --- Checking an installation -----------------------------------------------

export interface CheckItem {
  label: string;
  ok: boolean;
  /** What to do, when it is missing. */
  help: string;
}

export interface ComfyReport {
  found: boolean;
  version: string;
  gpu: { name: string; vramGb: number; vramFreeGb: number } | null;
  /** Models and custom nodes. */
  items: CheckItem[];
  /** True when everything needed is there. */
  ready: boolean;
  /** Advice that does not stop anything. */
  notes: string[];
}

interface SystemStats {
  system?: { comfyui_version?: string; argv?: string[] };
  devices?: { name?: string; type?: string; vram_total?: number; vram_free?: number }[];
}

type ObjectInfo = Record<string, { input?: { required?: Record<string, unknown> } }>;

/** The choices of a drop-down input, in either shape ComfyUI describes them. */
function choices(info: ObjectInfo, node: string, input: string): string[] {
  const spec = info[node]?.input?.required?.[input];
  if (!Array.isArray(spec)) return [];
  if (Array.isArray(spec[0])) return spec[0] as string[];
  return (spec[1] as { options?: string[] } | undefined)?.options ?? [];
}

/** "cuda:0 NVIDIA GeForce RTX 3060 : cudaMallocAsync" → "NVIDIA GeForce RTX 3060". */
export const gpuName = (device: string): string =>
  device.replace(/^\w+(:\d+)?\s+/, "").replace(/\s+:\s+.*$/, "") || device;

/** The text model's name without its quantisation, as the GGUF loader compares it with the mmproj file. */
export const encoderStem = (clip: string): string =>
  clip
    .replace(/^.*[\\/]/, "")
    .replace(/\.[^.]+$/, "")
    .toLowerCase()
    .replace(/[-_]?(?:ud-)?i?q[0-9]_[a-z0-9_-]{1,8}$/i, "");

/** "qwen-image-edit-2511-Q4_K_M.gguf" → "Qwen-Image-Edit": the model's name without version and quantisation. */
export function modelLabel(file: string): string {
  const name = file.replace(/^.*[\\/]/, "").replace(/\.[^.]+$/, "");
  const words: string[] = [];
  for (const word of name.split(/[-_]/)) {
    if (/^(\d|q\d|fp\d|bf\d|v\d|gguf$)/i.test(word)) break;
    if (word) words.push(word[0].toUpperCase() + word.slice(1));
  }
  return words.join("-") || name;
}

const GGUF_NODES = ["UnetLoaderGGUF", "CLIPLoaderGGUF"];

const gb = (bytes: number | undefined) => Math.round(((bytes ?? 0) / 1024 ** 3) * 10) / 10;

const asFailure = (e: unknown): TransportFailure =>
  e && typeof e === "object" && "kind" in e
    ? (e as TransportFailure)
    : { kind: "failed", message: e instanceof Error ? e.message : String(e) };

export async function checkComfy(
  transport: ComfyTransport,
  models: ModelFiles,
): Promise<ComfyReport> {
  const missing = (notes: string[]): ComfyReport => ({
    found: false,
    version: "",
    gpu: null,
    items: [],
    ready: false,
    notes,
  });
  let stats: SystemStats;
  try {
    stats = (await transport.get("/system_stats")) as SystemStats;
  } catch (e) {
    const failure = asFailure(e);
    return missing(failure.kind === "setup" ? [failure.message] : []);
  }
  if (!stats?.system) return missing(["Something answers at this address, but it is not ComfyUI."]);

  const classes = requiredNodeClasses();
  const info: ObjectInfo = Object.assign(
    {},
    ...(await Promise.all(classes.map((c) => transport.get(`/object_info/${c}`)))),
  );

  const items: CheckItem[] = [];
  const absent = classes.filter((c) => !info[c]);
  items.push({
    label: "ComfyUI-GGUF custom node",
    ok: !absent.some((c) => GGUF_NODES.includes(c)),
    help: "Install the custom node “ComfyUI-GGUF” (by city96) in ComfyUI's custom_nodes folder.",
  });
  const otherAbsent = absent.filter((c) => !GGUF_NODES.includes(c));
  items.push({
    label: "Nodes that come with ComfyUI",
    ok: otherAbsent.length === 0,
    help: `Update ComfyUI. It lacks: ${otherAbsent.join(", ")}.`,
  });

  const model = (label: string, file: string, node: string, input: string, folder: string) => {
    const found = choices(info, node, input).includes(file);
    items.push({
      label: `${label}: ${file}`,
      ok: found,
      help: `Put this file in ComfyUI's models/${folder} folder, or change the file name under advanced options.`,
    });
  };
  model("Image model", models.unet, "UnetLoaderGGUF", "unet_name", "unet");
  model("Text model", models.clip, "CLIPLoaderGGUF", "clip_name", "text_encoders");
  const stem = encoderStem(models.clip);
  const mmproj = choices(info, "CLIPLoaderGGUF", "clip_name").find(
    (f) => f.toLowerCase().includes("mmproj") && f.toLowerCase().includes(stem),
  );
  items.push({
    label: mmproj
      ? `Picture reader (mmproj): ${mmproj}`
      : "Picture reader (mmproj) for the text model",
    ok: !!mmproj,
    help: `Put the mmproj file next to the text model. Its name must contain “${stem}”.`,
  });
  model("VAE", models.vae, "VAELoader", "vae_name", "vae");
  if (models.lora) model("Speed-up LoRA", models.lora, "LoraLoaderModelOnly", "lora_name", "loras");

  const device = stats.devices?.[0];
  const notes: string[] = [];
  if (device && device.type === "cpu")
    notes.push("ComfyUI runs on the processor only: drawing will be very slow.");
  if (!(stats.system.argv ?? []).includes("--cache-lru")) {
    notes.push(
      "For faster batches, start ComfyUI with “--cache-lru 300”. The app does this when it starts ComfyUI.",
    );
  }
  return {
    found: true,
    version: stats.system.comfyui_version ?? "",
    gpu: device
      ? {
          name: gpuName(device.name ?? ""),
          vramGb: gb(device.vram_total),
          vramFreeGb: gb(device.vram_free),
        }
      : null,
    items,
    ready: items.every((i) => i.ok),
    notes,
  };
}

// --- Drawing ----------------------------------------------------------------

const MESSAGES = {
  unreachable: "The engine is not answering.",
  stopped: "The engine stopped while drawing.",
  missing: "The engine is missing a model or an add-on. “Test connection” in Settings shows which.",
  memory: "The engine ran out of memory. Close other programs, then press Retry.",
  failed: "The engine could not draw this picture. Press Retry.",
};

/** Turns a transport failure into a sentence for the user. */
export function explain(e: unknown, started = false): EngineError {
  if (e instanceof EngineError) return e;
  const failure = asFailure(e);
  const detail = `${failure.message} ${JSON.stringify(failure.detail ?? "")}`;
  switch (failure.kind) {
    case "cancelled":
      return cancelled();
    case "unreachable":
      return new EngineError(
        "unreachable",
        started ? MESSAGES.stopped : MESSAGES.unreachable,
        detail,
      );
    case "setup":
      return new EngineError("unreachable", failure.message, detail);
    case "rejected":
      return /value_not_in_list|missing_node_type|does not exist|not in list/i.test(detail)
        ? new EngineError("missing", MESSAGES.missing, detail)
        : new EngineError("failed", MESSAGES.failed, detail);
    case "failed":
      return /out of memory|outofmemory|alloc|paging file/i.test(detail)
        ? new EngineError("memory", MESSAGES.memory, detail)
        : new EngineError("failed", MESSAGES.failed, detail);
  }
}

const STAGES: Record<string, [fraction: number, note: string]> = {
  UnetLoaderGGUF: [0.02, "Loading the models"],
  CLIPLoaderGGUF: [0.04, "Loading the models"],
  VAELoader: [0.05, "Loading the models"],
  LoraLoaderModelOnly: [0.06, "Loading the models"],
  LoadImage: [0.08, "Reading the reference pictures"],
  VAEEncode: [0.1, "Reading the reference pictures"],
  TextEncodeQwenImageEditPlus: [0.12, "Reading the prompt"],
  KSampler: [0.2, "Preparing to draw"],
  VAEDecode: [0.95, "Finishing"],
  SaveImage: [0.98, "Finishing"],
};

export interface ComfyOptions {
  models: ModelFiles;
  /** Milliseconds; replaced in tests. */
  now?: () => number;
}

export function createComfyEngine(transport: ComfyTransport, options: ComfyOptions): ImageEngine {
  const now = options.now ?? Date.now;

  async function upload(references: ImageSource[]): Promise<string[]> {
    const names: string[] = [];
    for (const reference of references) {
      // The app's picture names are unique, so the same picture is stored once in ComfyUI.
      names.push(
        await transport.upload(reference, `alisketra_${reference.path.split("/").at(-1)}`),
      );
    }
    return names;
  }

  /** ComfyUI keeps no copies. A copy that cannot be removed only wastes space, so a failure here is not one. */
  async function discard(file: ComfyOutput, kept: ImageSource): Promise<void> {
    try {
      await transport.discard(file, kept);
    } catch (e) {
      console.warn("Could not remove ComfyUI's copy", file.filename, e);
    }
  }

  /** Removes the reference pictures put into ComfyUI's input folder (they may be photos of people). */
  async function discardUploads(references: ImageSource[], names: string[]): Promise<void> {
    for (const [i, name] of names.entries())
      await discard({ filename: name, subfolder: "", type: "input" }, references[i]);
  }

  const graphFor = (request: ImageRequest, references: string[]) =>
    buildGraph(request.kind, {
      models: options.models,
      prompt: request.prompt,
      seed: request.seed,
      width: request.width,
      height: request.height,
      references,
      prefix: `alisketra/${request.kind}`,
    });

  /** Runs a graph, passing on a cancel and turning events into progress. */
  async function run(graph: Graph, context: RunContext): Promise<ComfyOutput[]> {
    if (context.signal.aborted) throw cancelled();
    const promptId = newId();
    const stop = () => void transport.cancel(promptId).catch(() => {});
    context.signal.addEventListener("abort", stop, { once: true });
    try {
      return await transport.run(graph, promptId, (event) => {
        const node = event.node ? graph[event.node] : undefined;
        if (event.type === "executing" && node) {
          const stage = STAGES[node.class_type];
          if (stage) context.progress(...stage);
        } else if (event.type === "progress" && event.max) {
          const value = event.value ?? 0;
          context.progress(
            0.2 + 0.72 * (value / event.max),
            `Drawing, step ${value} of ${event.max}`,
          );
        }
      });
    } catch (e) {
      throw context.signal.aborted ? cancelled() : explain(e, true);
    } finally {
      context.signal.removeEventListener("abort", stop);
    }
  }

  return {
    async prepare(requests, context) {
      // Only worth it for different prompts, and only kept by a ComfyUI that caches more than the last job.
      const different = new Set(requests.map((r) => JSON.stringify([r.prompt, r.references])));
      if (different.size < 2) return;
      let cached = false;
      try {
        const stats = (await transport.get("/system_stats")) as SystemStats;
        cached = (stats.system?.argv ?? []).includes("--cache-lru");
      } catch (e) {
        throw explain(e);
      }
      if (!cached) return;
      context.progress(null, "Reading all the prompts");
      const graphs: Graph[] = [];
      const uploads: { references: ImageSource[]; names: string[] }[] = [];
      try {
        try {
          for (const request of requests) {
            const names = await upload(request.references);
            uploads.push({ references: request.references, names });
            graphs.push(graphFor(request, names).graph);
          }
        } catch (e) {
          throw explain(e);
        }
        await run(encodePass(graphs), context);
      } finally {
        for (const { references, names } of uploads) await discardUploads(references, names);
      }
    },

    async generate(request, target, context): Promise<ImageMetadata> {
      const started = now();
      context.progress(null, "Sending to ComfyUI");
      let references: string[];
      try {
        references = await upload(request.references);
      } catch (e) {
        throw explain(e);
      }
      const { graph, version } = graphFor(request, references);
      try {
        const outputs = await run(graph, context);
        if (!outputs.length)
          throw new EngineError("failed", MESSAGES.failed, "The job produced no picture.");
        try {
          await transport.download(outputs[0], target);
        } catch (e) {
          throw explain(e, true);
        }
        // Now that it is in the project, ComfyUI's copy goes.
        await discard(outputs[0], target);
      } finally {
        await discardUploads(request.references, references);
      }
      const { unet, lora } = options.models;
      return {
        prompt: request.prompt,
        seed: request.seed,
        engine: "comfyui",
        modelLabel: modelLabel(unet),
        model: lora ? `${unet} + ${lora}` : unet,
        workflow: request.kind,
        workflowVersion: version,
        references: request.references.map((r) => r.path),
        seconds: Math.round((now() - started) / 100) / 10,
      };
    },

    async release() {
      // Nothing is asked of ComfyUI. Told to unload (POST /free, in either form), version 0.46 with the GGUF loader
      // ends with an access violation when a model only partly fits in video memory. It makes room by itself when
      // it loads the next model, and the supervisor stops it after a while without drawing, which frees everything.
    },
  };
}
