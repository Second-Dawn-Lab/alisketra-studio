// The ComfyUI engine against a pretend transport. The fixtures in fixtures/comfy are the graphs the spike's own
// Python code builds (D:\alisketra-spike\scripts\workflows.py), so the templates are checked against the original.

import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import {
  checkComfy,
  createComfyEngine,
  encoderStem,
  explain,
  gpuName,
  modelLabel,
  type ComfyEvent,
  type ComfyTransport,
} from "../src/data/engines/comfy/engine.ts";
import {
  buildGraph,
  encodePass,
  requiredNodeClasses,
  type Graph,
} from "../src/data/engines/comfy/workflows.ts";
import type { ImageRequest, RunContext } from "../src/data/engines/image.ts";
import { DEFAULT_COMFY } from "../src/data/settings.ts";

const models = DEFAULT_COMFY;
const fixture = (name: string): Graph =>
  JSON.parse(readFileSync(new URL(`./fixtures/comfy/${name}.json`, import.meta.url), "utf8"));
const values = {
  models,
  prompt: "a prompt",
  seed: 7,
  width: 928,
  height: 1152,
  prefix: "alisketra",
};

test("the templates build the spike's graphs", () => {
  const text = buildGraph("text-to-image", { ...values, references: [] });
  assert.deepEqual(text.graph, fixture("text-to-image"));
  assert.equal(text.version, 1);
  assert.deepEqual(
    buildGraph("sheet", { ...values, references: ["one.png", "two.png"] }).graph,
    fixture("sheet"),
  );
  // The edit is the spike's, except that the picture is first brought to the asked size.
  const edit = buildGraph("edit", {
    ...values,
    width: 1344,
    height: 768,
    references: ["frame.png"],
  }).graph;
  assert.deepEqual(
    [edit.fit.class_type, edit.fit.inputs.width, edit.fit.inputs.height],
    ["ImageScale", 1344, 768],
  );
  delete edit.fit;
  for (const node of Object.values(edit)) {
    for (const [name, value] of Object.entries(node.inputs)) {
      if (Array.isArray(value) && value[0] === "fit") node.inputs[name] = ["load1", 0];
    }
  }
  assert.deepEqual(edit, fixture("edit"));
  assert.deepEqual(
    buildGraph("text-to-image", { ...values, models: { ...models, lora: "" }, references: [] })
      .graph,
    fixture("text-to-image-no-lora"),
  );
});

/** A node and everything it depends on, written out, so that node ids do not matter. */
function tree(graph: Graph, id: string): unknown {
  const node = graph[id];
  return [
    node.class_type,
    Object.keys(node.inputs)
      .sort()
      .map((name) => {
        const value = node.inputs[name];
        return [name, Array.isArray(value) ? [tree(graph, value[0]), value[1]] : value];
      }),
  ];
}
const shown = (graph: Graph) =>
  Object.values(graph)
    .filter((n) => n.class_type === "PreviewAny")
    .map((n) => JSON.stringify(tree(graph, (n.inputs.source as [string, number])[0])))
    .sort();

test("the encoding pass of a batch is the spike's, with shared nodes once", () => {
  const references = ["one.png", "two.png"];
  const pass = encodePass([
    buildGraph("sheet", { ...values, references }).graph,
    buildGraph("sheet", { ...values, prompt: "another", seed: 8, references }).graph,
  ]);
  const expected = fixture("encode-pass");
  assert.equal(Object.keys(pass).length, Object.keys(expected).length);
  assert.deepEqual(shown(pass), shown(expected));
  assert.ok(!Object.values(pass).some((n) => n.class_type === "KSampler"));
});

test("style pictures are only looked at, and a fourth is joined to the third", () => {
  const three = buildGraph("style", { ...values, references: ["1.png", "2.png", "3.png"] }).graph;
  for (const node of [three.pos_text, three.neg_text]) {
    // Without a vae nothing of a picture's composition reaches the new one.
    assert.equal(node.inputs.vae, undefined);
    assert.deepEqual(node.inputs.image3, ["load3", 0]);
  }
  assert.ok(!Object.values(three).some((n) => n.class_type === "FluxKontextImageScale"));
  const four = buildGraph("style", {
    ...values,
    references: ["1.png", "2.png", "3.png", "4.png"],
  }).graph;
  assert.deepEqual(
    [four.join4.class_type, four.join4.inputs.image1, four.join4.inputs.image2],
    ["ImageStitch", ["load3", 0], ["load4", 0]],
  );
  assert.deepEqual(four.pos_text.inputs.image3, ["join4", 0]);
  assert.equal(four.pos_text.inputs.image4, undefined);
  assert.equal(four.load4.inputs.image, "4.png");
  assert.ok(requiredNodeClasses().includes("ImageStitch"));
});

test("a workflow refuses pictures it cannot take", () => {
  assert.throws(() => buildGraph("sheet", { ...values, references: [] }), /needs a picture/);
  assert.throws(
    () => buildGraph("sheet", { ...values, references: ["1", "2", "3", "4"] }),
    /at most 3/,
  );
  assert.throws(() => buildGraph("text-to-image", { ...values, references: ["1"] }), /at most 0/);
});

interface Pretend extends ComfyTransport {
  calls: string[];
}

const ALL_FILES: Record<string, [input: string, files: string[]]> = {
  UnetLoaderGGUF: ["unet_name", [models.unet]],
  CLIPLoaderGGUF: ["clip_name", [models.clip, "Qwen2.5-VL-7B-Instruct-mmproj-F16.gguf"]],
  VAELoader: ["vae_name", [models.vae]],
  LoraLoaderModelOnly: ["lora_name", [models.lora]],
};

function pretend(
  overrides: Partial<ComfyTransport> = {},
  without: string[] = [],
  argv: string[] = [],
) {
  const calls: string[] = [];
  const transport: Pretend = {
    calls,
    async get(path) {
      calls.push(`get ${path}`);
      if (path === "/system_stats") {
        return {
          system: { comfyui_version: "0.46.0", argv },
          devices: [
            {
              name: "cuda:0 NVIDIA GeForce RTX 3060 : cudaMallocAsync",
              type: "cuda",
              vram_total: 12 * 1024 ** 3,
              vram_free: 11 * 1024 ** 3,
            },
          ],
        };
      }
      const node = path.replace("/object_info/", "");
      if (without.includes(node)) return {};
      const files = ALL_FILES[node];
      const required = files ? { [files[0]]: [files[1].filter((f) => !without.includes(f))] } : {};
      return { [node]: { input: { required } } };
    },
    async post(path) {
      calls.push(`post ${path}`);
    },
    async upload(source, name) {
      calls.push(`upload ${source.path} as ${name}`);
      return name;
    },
    async run(graph, _id, onEvent) {
      calls.push(`run ${Object.keys(graph).length}`);
      const events: ComfyEvent[] = [
        { type: "executing", node: "unet" },
        { type: "executing", node: "sample" },
        { type: "progress", node: "sample", value: 2, max: 4 },
      ];
      events.forEach(onEvent);
      return [{ filename: "a.png", subfolder: "alisketra", type: "output" }];
    },
    async cancel(id) {
      calls.push(`cancel ${id.length > 0}`);
    },
    async download(output, target) {
      calls.push(`download ${output.filename} to ${target.path}`);
    },
    async discard(file, kept) {
      calls.push(`discard ${file.type} ${file.filename}, kept as ${kept.path}`);
      return true;
    },
    ...overrides,
  };
  return transport;
}

const context = (controller = new AbortController()) => {
  const notes: string[] = [];
  const run: RunContext = {
    signal: controller.signal,
    progress: (fraction, note) =>
      notes.push(`${fraction === null ? "?" : fraction.toFixed(2)} ${note}`),
  };
  return { run, notes, controller };
};

const request = (patch: Partial<ImageRequest> = {}): ImageRequest => ({
  kind: "text-to-image",
  prompt: "a man",
  seed: 5,
  width: 928,
  height: 1152,
  references: [],
  ...patch,
});

test("testing the connection lists the graphics card and what is installed", async () => {
  const report = await checkComfy(pretend(), models);
  assert.ok(report.found && report.ready);
  assert.deepEqual(report.gpu, { name: "NVIDIA GeForce RTX 3060", vramGb: 12, vramFreeGb: 11 });
  assert.equal(report.items.length, 7);
  assert.match(report.notes.join(" "), /cache-lru/);
  assert.equal((await checkComfy(pretend({}, [], ["--cache-lru", "300"]), models)).notes.length, 0);
});

test("testing the connection says what is missing in plain words", async () => {
  const report = await checkComfy(
    pretend({}, ["UnetLoaderGGUF", "Qwen2.5-VL-7B-Instruct-mmproj-F16.gguf", models.lora]),
    models,
  );
  assert.ok(report.found && !report.ready);
  const missing = report.items.filter((i) => !i.ok).map((i) => i.label);
  assert.deepEqual(missing, [
    "ComfyUI-GGUF custom node",
    `Image model: ${models.unet}`,
    "Picture reader (mmproj) for the text model",
    `Speed-up LoRA: ${models.lora}`,
  ]);
  assert.match(
    report.items.find((i) => i.label.startsWith("Picture"))!.help,
    /qwen2\.5-vl-7b-instruct/,
  );
});

test("no answer means not found, and a refused address says why", async () => {
  const down = pretend({
    get: async () => Promise.reject({ kind: "unreachable", message: "refused" }),
  });
  assert.deepEqual((await checkComfy(down, models)).found, false);
  const wrong = pretend({
    get: async () => Promise.reject({ kind: "setup", message: "Only this computer." }),
  });
  assert.deepEqual((await checkComfy(wrong, models)).notes, ["Only this computer."]);
});

test("names are read the way ComfyUI writes them", () => {
  assert.equal(
    gpuName("cuda:0 NVIDIA GeForce RTX 3060 : cudaMallocAsync"),
    "NVIDIA GeForce RTX 3060",
  );
  assert.equal(gpuName("mps"), "mps");
  assert.equal(encoderStem("sub\\Qwen2.5-VL-7B-Instruct-Q4_K_M.gguf"), "qwen2.5-vl-7b-instruct");
});

test("a picture is drawn, fetched and described", async () => {
  const transport = pretend();
  let clock = 0;
  const engine = createComfyEngine(transport, { models, now: () => (clock += 41_500) });
  const { run, notes } = context();
  const made = await engine.generate(
    request({ kind: "sheet", references: [{ root: "r", path: "assets/images/abc.png" }] }),
    { root: "r", path: "assets/images/new.png" },
    run,
  );
  assert.deepEqual(transport.calls, [
    "upload assets/images/abc.png as alisketra_abc.png",
    "run 16",
    "download a.png to assets/images/new.png",
    // Nothing of it stays in ComfyUI's folders: neither the picture nor the reference put in.
    "discard output a.png, kept as assets/images/new.png",
    "discard input alisketra_abc.png, kept as assets/images/abc.png",
  ]);
  assert.deepEqual(made, {
    prompt: "a man",
    seed: 5,
    engine: "comfyui",
    modelLabel: "Qwen-Image-Edit",
    model: `${models.unet} + ${models.lora}`,
    workflow: "sheet",
    workflowVersion: 1,
    references: ["assets/images/abc.png"],
    seconds: 41.5,
  });
  assert.ok(notes.includes("0.56 Drawing, step 2 of 4"), notes.join("; "));
});

test("ComfyUI's copy goes only after the picture is safely fetched", async () => {
  const references = [{ root: "r", path: "assets/images/abc.png" }];
  const failing = pretend({
    download: async () => Promise.reject({ kind: "failed", message: "disk full" }),
  });
  await assert.rejects(
    createComfyEngine(failing, { models }).generate(
      request({ kind: "sheet", references }),
      { root: "r", path: "assets/images/new.png" },
      context().run,
    ),
  );
  assert.deepEqual(
    failing.calls.filter((c) => c.startsWith("discard")),
    ["discard input alisketra_abc.png, kept as assets/images/abc.png"],
  );
  // A copy that cannot be removed does not fail the picture.
  const stuck = pretend({ discard: async () => Promise.reject(new Error("in use")) });
  await createComfyEngine(stuck, { models }).generate(
    request(),
    { root: "r", path: "assets/images/new.png" },
    context().run,
  );
});

test("a model's badge name leaves out version and quantisation", () => {
  assert.equal(modelLabel(models.unet), "Qwen-Image-Edit");
  assert.equal(modelLabel("sub\\flux1-dev-Q5_K_S.gguf"), "Flux1-Dev");
  assert.equal(modelLabel("model.safetensors"), "Model");
});

test("transport failures become sentences, never raw errors", () => {
  const cases: [Parameters<typeof explain>[0], boolean, string, RegExp][] = [
    [{ kind: "unreachable", message: "os error 10061" }, false, "unreachable", /not answering/],
    [{ kind: "unreachable", message: "reset" }, true, "unreachable", /stopped while drawing/],
    [
      { kind: "rejected", message: "400", detail: { type: "value_not_in_list" } },
      true,
      "missing",
      /missing a model/,
    ],
    [{ kind: "failed", message: "CUDA out of memory" }, true, "memory", /ran out of memory/],
    [{ kind: "failed", message: "KeyError: 'x'" }, true, "failed", /could not draw/],
    [new TypeError("boom"), true, "failed", /could not draw/],
    [{ kind: "cancelled", message: "" }, true, "cancelled", /Cancelled/],
  ];
  for (const [input, started, kind, words] of cases) {
    const error = explain(input, started);
    assert.equal(error.kind, kind);
    assert.match(error.message, words);
    assert.doesNotMatch(error.message, /os error|KeyError|10061/);
  }
});

test("cancelling a drawing tells ComfyUI", async () => {
  const controller = new AbortController();
  const transport = pretend({
    async run() {
      controller.abort();
      throw { kind: "cancelled", message: "" };
    },
  });
  const engine = createComfyEngine(transport, { models });
  await assert.rejects(
    engine.generate(request(), { root: "r", path: "assets/x.png" }, context(controller).run),
    { kind: "cancelled" },
  );
  assert.ok(transport.calls.includes("cancel true"));
});

test("prompts are read together only when that helps", async () => {
  const batch = [request({ seed: 1 }), request({ seed: 2 })];
  const different = [request({ prompt: "a" }), request({ prompt: "b" })];
  for (const [requests, argv, runs] of [
    [batch, ["--cache-lru"], 0],
    [different, [], 0],
    [different, ["--cache-lru", "300"], 1],
  ] as const) {
    const transport = pretend({}, [], [...argv]);
    await createComfyEngine(transport, { models }).prepare([...requests], context().run);
    assert.equal(transport.calls.filter((c) => c.startsWith("run")).length, runs);
  }
  // References put in for the reading pass are removed after it.
  const transport = pretend({}, [], ["--cache-lru", "300"]);
  const references = [{ root: "r", path: "assets/images/abc.png" }];
  await createComfyEngine(transport, { models }).prepare(
    different.map((r) => ({ ...r, kind: "sheet" as const, references })),
    context().run,
  );
  assert.equal(transport.calls.filter((c) => c.startsWith("discard input")).length, 2);
});

test("ComfyUI is not told to unload its models, which can crash it", async () => {
  const transport = pretend();
  await createComfyEngine(transport, { models }).release();
  assert.deepEqual(transport.calls, []);
  assert.ok(requiredNodeClasses().includes("TextEncodeQwenImageEditPlus"));
});
