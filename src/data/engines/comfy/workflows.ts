// Builds ComfyUI graphs (the API format) from the JSON templates in ./templates.

import type { ImageKind } from "../image.ts";
import cutout from "./templates/cutout.json" with { type: "json" };
import edit from "./templates/edit.json" with { type: "json" };
import sheet from "./templates/sheet.json" with { type: "json" };
import style from "./templates/style.json" with { type: "json" };
import textToImage from "./templates/text-to-image.json" with { type: "json" };

/** A node input: a value, or a link to another node's output. */
export type Input = string | number | boolean | [node: string, output: number];

export interface Node {
  class_type: string;
  inputs: Record<string, Input>;
}

export type Graph = Record<string, Node>;

interface Template {
  id: string;
  version: number;
  defaults: Record<string, string | number>;
  graph: Graph;
  reference?: {
    max: number;
    nodes: Graph;
    inputs: Record<string, Record<string, Input>>;
  };
  /** How pictures beyond the three the text node takes are joined into the third. */
  join?: { node: string; inputs: Record<string, Input> };
}

export const TEMPLATES: Record<ImageKind, Template> = {
  "text-to-image": textToImage as unknown as Template,
  sheet: sheet as unknown as Template,
  edit: edit as unknown as Template,
  style: style as unknown as Template,
  cutout: cutout as unknown as Template,
};

/** Workflows that change one given picture. */
const CHANGES_ONE: ReadonlySet<ImageKind> = new Set(["edit", "cutout"]);

/** The text node of Qwen-Image-Edit takes this many pictures. */
const TEXT_PICTURES = 3;

export interface ModelFiles {
  unet: string;
  clip: string;
  vae: string;
  /** Empty: no LoRA. */
  lora: string;
}

export interface GraphValues {
  models: ModelFiles;
  prompt: string;
  seed: number;
  width: number;
  height: number;
  /** File names in ComfyUI's input folder. */
  references: string[];
  prefix: string;
}

/** Replaces "$name" strings by their values and "#" by a reference's number. */
function fill(value: Input, values: Record<string, string | number>, number: string): Input {
  if (Array.isArray(value)) return [value[0].replace("#", number), value[1]];
  if (typeof value === "string" && value.startsWith("$")) {
    const filled = values[value.slice(1)];
    if (filled === undefined)
      throw new Error(`The workflow template asks for an unknown value: ${value}`);
    return filled;
  }
  return value;
}

const fillNode = (node: Node, values: Record<string, string | number>, number = ""): Node => ({
  class_type: node.class_type,
  inputs: Object.fromEntries(
    Object.entries(node.inputs).map(([name, value]) => [name, fill(value, values, number)]),
  ),
});

export function buildGraph(kind: ImageKind, input: GraphValues): { graph: Graph; version: number } {
  const template = TEMPLATES[kind];
  const references = input.references;
  const max = CHANGES_ONE.has(kind) ? 1 : (template.reference?.max ?? 0);
  if (references.length > max)
    throw new Error(`The "${kind}" workflow takes at most ${max} pictures.`);
  if (kind !== "text-to-image" && references.length === 0) {
    throw new Error(`The "${kind}" workflow needs a picture to work from.`);
  }

  const values: Record<string, string | number> = {
    ...template.defaults,
    ...input.models,
    prompt: input.prompt,
    seed: input.seed,
    width: input.width,
    height: input.height,
    prefix: input.prefix,
    frame: references[0] ?? "",
  };
  const graph: Graph = {};
  for (const [id, node] of Object.entries(template.graph)) graph[id] = fillNode(node, values);

  if (template.reference) {
    for (const [index, reference] of references.entries()) {
      const number = String(index + 1);
      const own = { ...values, reference };
      for (const [id, node] of Object.entries(template.reference.nodes)) {
        graph[id.replace("#", number)] = fillNode(node, own, number);
      }
      for (const [target, inputs] of Object.entries(template.reference.inputs)) {
        for (const [name, value] of Object.entries(inputs)) {
          graph[target].inputs[name.replace("#", number)] = fill(value, own, number);
        }
      }
    }
  }

  if (template.join && references.length > TEXT_PICTURES) {
    const last = TEXT_PICTURES;
    let joined: Input = [`load${last}`, 0];
    for (let n = last + 1; n <= references.length; n++) {
      graph[`join${n}`] = {
        class_type: template.join.node,
        inputs: { ...template.join.inputs, image1: joined, image2: [`load${n}`, 0] },
      };
      joined = [`join${n}`, 0];
    }
    for (const [target, inputs] of Object.entries(template.reference!.inputs)) {
      for (const name of Object.keys(inputs)) {
        graph[target].inputs[name.replace("#", String(last))] = joined;
        for (let n = last + 1; n <= references.length; n++) {
          delete graph[target].inputs[name.replace("#", String(n))];
        }
      }
    }
  }

  // Without a LoRA its node goes, and whatever used it takes the model the LoRA took.
  if (!input.models.lora && graph.lora) {
    const model = graph.lora.inputs.model;
    delete graph.lora;
    for (const node of Object.values(graph)) {
      for (const [name, value] of Object.entries(node.inputs)) {
        if (Array.isArray(value) && value[0] === "lora") node.inputs[name] = model;
      }
    }
  }
  return { graph, version: template.version };
}

/** A short, stable id for a node body (FNV-1a; it only has to tell different bodies apart). */
function bodyId(body: string): string {
  let a = 0x811c9dc5;
  let b = 0x01000193;
  for (let i = 0; i < body.length; i++) {
    a = Math.imul(a ^ body.charCodeAt(i), 0x01000193) >>> 0;
    b = Math.imul(b ^ body.charCodeAt(body.length - 1 - i), 0x01000193) >>> 0;
  }
  return `n${a.toString(16).padStart(8, "0")}${b.toString(16).padStart(8, "0")}`;
}

/**
 * One graph that computes the text conditioning of every job and nothing else (the spike's encode_pass). ComfyUI
 * caches nodes by their inputs, so with an LRU cache the jobs reuse these results and the text model is loaded once
 * for the whole batch.
 */
export function encodePass(graphs: Graph[]): Graph {
  const merged: Graph = {};
  const copy = (graph: Graph, id: string): string => {
    const node = graph[id];
    const inputs = Object.fromEntries(
      Object.entries(node.inputs).map(([name, value]) => [
        name,
        Array.isArray(value) ? ([copy(graph, value[0]), value[1]] as [string, number]) : value,
      ]),
    );
    const body = { class_type: node.class_type, inputs };
    const sorted = JSON.stringify([
      node.class_type,
      Object.keys(inputs)
        .sort()
        .map((k) => [k, inputs[k]]),
    ]);
    const newId = bodyId(sorted);
    merged[newId] = body;
    return newId;
  };
  for (const graph of graphs) {
    for (const output of ["pos", "neg"]) {
      const id = copy(graph, output);
      merged[`show_${id}`] = { class_type: "PreviewAny", inputs: { source: [id, 0] } };
    }
  }
  return merged;
}

/** Every node class the templates use: what a ComfyUI must have installed. */
export const requiredNodeClasses = (): string[] => [
  ...new Set(
    [
      ...Object.values(TEMPLATES).flatMap((t) => [
        ...Object.values(t.graph),
        ...Object.values(t.reference?.nodes ?? {}),
        ...(t.join ? [{ class_type: t.join.node }] : []),
      ]),
      { class_type: "PreviewAny" },
    ].map((n) => n.class_type),
  ),
];
