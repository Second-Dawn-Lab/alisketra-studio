// Settings → Who draws? → ComfyUI: where it is, whether it has what is needed, and when it is stopped. Starting and
// stopping it by hand is only needed in special cases, so it is among the advanced options.

import { Button, Spinner } from "@seconddawn/ui";
import { useEffect, useRef, useState } from "react";
import { useApp } from "../app/context.ts";
import { supervisor, useEngine } from "../app/studio.ts";
import { FieldName } from "../components/Info.tsx";
import { EngineChip } from "../components/Studio.tsx";
import { checkComfy, type ComfyReport } from "../data/engines/comfy/engine.ts";
import { ENGINE_MESSAGES } from "../data/engines/comfy/supervisor.ts";
import { DEFAULT_COMFY, IDLE_CHOICES, type ComfySettings } from "../data/settings.ts";
import { comfyTransport, findModelPaths, serverStatus } from "../platform/comfy.ts";
import { pickFile, pickFolder } from "../platform/tauri.ts";

const MODEL_FIELDS = [
  { key: "unet", label: "Image model (models/unet)", hint: "engine.unet" },
  { key: "clip", label: "Text model (models/text_encoders)", hint: "engine.clip" },
  { key: "vae", label: "VAE (models/vae)", hint: "engine.vae" },
  { key: "lora", label: "Speed-up LoRA (models/loras), empty for none", hint: "engine.lora" },
] as const;

export function ComfyPanel() {
  const { settings, patchSettings } = useApp();
  const engine = useEngine();
  const comfy = settings.comfy;
  const change = (patch: Partial<ComfySettings>) =>
    patchSettings({ comfy: { ...comfy, ...patch } });
  const [report, setReport] = useState<ComfyReport | null>(null);
  const [testing, setTesting] = useState(false);
  const [log, setLog] = useState("");
  /** Whether the search for a model paths file near the folder found one. */
  const [search, setSearch] = useState<"found" | "none" | null>(null);
  const searched = useRef(comfy.folder);

  /** Sets the folder and looks inside and next to it for the model paths file, to fill it in. */
  const setFolder = async (folder: string) => {
    searched.current = folder;
    const found = folder.trim() ? await findModelPaths(folder).catch(() => null) : null;
    setSearch(!folder.trim() ? null : found ? "found" : "none");
    change({ folder, ...(found ? { modelPathsFile: found } : {}) });
  };
  // A folder chosen with an earlier version has not been searched yet.
  useEffect(() => {
    if (comfy.folder && !comfy.modelPathsFile) void setFolder(comfy.folder);
    // Once, when the panel opens.
  }, []);

  // A result for other settings would mislead.
  useEffect(() => setReport(null), [comfy.address, comfy.unet, comfy.clip, comfy.vae, comfy.lora]);
  useEffect(() => {
    void serverStatus().then((s) => setLog(s.log));
  }, []);

  const failed = (note: string): ComfyReport => ({
    found: false,
    version: "",
    gpu: null,
    items: [],
    ready: false,
    notes: [note],
  });

  const test = async () => {
    setTesting(true);
    setReport(null);
    try {
      // An engine that is off is started for the test, as for a drawing.
      if (comfy.folder.trim()) await supervisor.ensureReady();
      setReport(await checkComfy(comfyTransport(comfy.address), comfy));
    } catch (e) {
      console.warn(e);
      setReport(
        failed(e instanceof Error ? e.message : "The engine stopped answering during the test."),
      );
    }
    setTesting(false);
  };

  const byHand = (action: () => Promise<unknown>) => () =>
    void action().catch((e) => console.warn(e));

  const browseFolder = async () => {
    const folder = await pickFolder("The ComfyUI folder", comfy.folder);
    if (folder) await setFolder(folder);
  };

  const modelPaths = (
    <div className="field">
      <FieldName hint="engine.modelPaths">
        Model paths file (extra_model_paths.yaml), used when the app starts ComfyUI
      </FieldName>
      <div className="row">
        <input
          type="text"
          className="grow"
          spellCheck={false}
          aria-label="Model paths file"
          value={comfy.modelPathsFile}
          placeholder="Only if your models are outside the ComfyUI folder"
          onChange={(e) => change({ modelPathsFile: e.target.value })}
        />
        <Button
          onClick={() =>
            void pickFile("Model paths file", ["yaml", "yml"]).then(
              (modelPathsFile) => modelPathsFile && change({ modelPathsFile }),
            )
          }
        >
          Browse…
        </Button>
      </div>
    </div>
  );
  const ask = search === "none" && !comfy.modelPathsFile;

  return (
    <div className="comfy">
      <p className="muted">
        The app starts ComfyUI when you draw and stops it again when you have not drawn for a while.
        If it crashes, it is restarted and the drawing goes on.
      </p>

      <div className="field">
        <FieldName hint="engine.folder">ComfyUI folder</FieldName>
        <div className="row">
          <input
            type="text"
            className="grow"
            spellCheck={false}
            aria-label="ComfyUI folder"
            value={comfy.folder}
            placeholder="The portable package, or the folder with main.py"
            onChange={(e) => {
              setSearch(null);
              change({ folder: e.target.value });
            }}
            onBlur={(e) => {
              // Only a new folder is searched: leaving the field must not undo a file chosen by hand.
              if (e.target.value !== searched.current) void setFolder(e.target.value);
            }}
          />
          <Button onClick={() => void browseFolder()}>Browse…</Button>
        </div>
      </div>
      {search === "found" && !settings.showAdvanced && (
        <p className="muted" role="status">
          Model paths file found: <code>{comfy.modelPathsFile}</code>
        </p>
      )}
      {ask && !settings.showAdvanced && (
        <>
          <p className="notice" role="status">
            No extra_model_paths.yaml was found inside or next to this folder. If your models are
            stored somewhere else, choose it here. Otherwise leave this empty.
          </p>
          {modelPaths}
        </>
      )}

      <div className="field">
        <FieldName hint="engine.idle">Stop the engine after this long without drawing</FieldName>
        <select
          className="dw-select"
          aria-label="Stop the engine after"
          value={settings.engineIdleMinutes}
          onChange={(e) => patchSettings({ engineIdleMinutes: Number(e.target.value) })}
        >
          {[...new Set<number>([...IDLE_CHOICES, settings.engineIdleMinutes])].map((minutes) => (
            <option key={minutes} value={minutes}>
              {minutes === 0 ? "Never" : `${minutes} ${minutes === 1 ? "minute" : "minutes"}`}
            </option>
          ))}
        </select>
      </div>

      <div className="field">
        <FieldName hint="engine.address">Address (on this computer)</FieldName>
        <input
          type="text"
          spellCheck={false}
          aria-label="Address"
          value={comfy.address}
          placeholder={DEFAULT_COMFY.address}
          onChange={(e) => change({ address: e.target.value })}
        />
      </div>
      <div className="row">
        <Button variant="primary" onClick={() => void test()} disabled={testing}>
          Test connection
        </Button>
        <EngineChip />
        {testing && <Spinner />}
        {testing && engine.state === "warming" && (
          <span className="muted">{ENGINE_MESSAGES.warming}</span>
        )}
      </div>

      {report && (
        <div className="report" role="status">
          {report.found ? (
            <>
              <p className="report__head status--ready">
                ✓ ComfyUI found{report.version && ` (version ${report.version})`}
              </p>
              {report.gpu && (
                <p>
                  {report.gpu.name} · {report.gpu.vramGb} GB video memory, {report.gpu.vramFreeGb}{" "}
                  GB free
                </p>
              )}
              <ul>
                {report.items.map((item) => (
                  <li key={item.label} className={item.ok ? "report__ok" : "report__missing"}>
                    <span aria-hidden="true">{item.ok ? "✓" : "✗"}</span>
                    <div>
                      {item.ok ? item.label : <strong>Missing: {item.label}</strong>}
                      {!item.ok && <p className="muted">{item.help}</p>}
                    </div>
                  </li>
                ))}
              </ul>
              <p className={report.ready ? "status--ready" : "status--needs_fix"}>
                {report.ready
                  ? "Everything needed is there."
                  : "Add what is missing, then test again."}
              </p>
            </>
          ) : (
            <p className="report__head status--needs_fix">
              ✗ No ComfyUI answers at this address.
              {!comfy.folder.trim() && " Choose its folder so that the app can start it."}
            </p>
          )}
          {report.notes.map((note) => (
            <p key={note} className="muted">
              {note}
            </p>
          ))}
        </div>
      )}

      {settings.showAdvanced && (
        <div className="comfy__advanced">
          <div className="row">
            <Button
              disabled={!comfy.folder || engine.state !== "off"}
              onClick={byHand(() => supervisor.ensureReady())}
            >
              Start engine
            </Button>
            <Button
              disabled={engine.state === "off" || engine.state === "drawing"}
              onClick={byHand(() => supervisor.stop())}
            >
              Stop engine
            </Button>
            <span className="muted">Only needed in special cases.</span>
          </div>
          {modelPaths}
          <div className="field">
            <FieldName hint="engine.options">Start options</FieldName>
            <input
              type="text"
              spellCheck={false}
              aria-label="Start options"
              value={comfy.startOptions}
              onChange={(e) => change({ startOptions: e.target.value })}
            />
          </div>
          {MODEL_FIELDS.map(({ key, label, hint }) => (
            <div key={key} className="field">
              <FieldName hint={hint}>{label}</FieldName>
              <input
                type="text"
                spellCheck={false}
                aria-label={label}
                value={comfy[key]}
                onChange={(e) => change({ [key]: e.target.value })}
              />
            </div>
          ))}
          <div className="row">
            <Button
              onClick={() =>
                change({
                  unet: DEFAULT_COMFY.unet,
                  clip: DEFAULT_COMFY.clip,
                  vae: DEFAULT_COMFY.vae,
                  lora: DEFAULT_COMFY.lora,
                })
              }
            >
              Default model names
            </Button>
          </div>
          <p className="muted">
            ComfyUI’s log: <code>{log}</code>
          </p>
        </div>
      )}
    </div>
  );
}
