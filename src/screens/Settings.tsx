import { Button, RadioGroup, Switch } from "@seconddawn/ui";
import { useEffect, useState } from "react";
import { useApp } from "../app/context.ts";
import { Pills } from "../components/common.tsx";
import { PROJECT_SCHEMA_VERSION } from "../data/schema.ts";
import { ARTIST_CHOICES, THEME_CHOICES, WRITER_CHOICES } from "../data/settings.ts";
import { appInfo, pickFolder, type AppInfo } from "../platform/tauri.ts";
import { ComfyPanel } from "./ComfyPanel.tsx";
import { Info } from "../components/Info.tsx";

export function Settings() {
  const app = useApp();
  const { settings, patchSettings } = app;
  const [info, setInfo] = useState<AppInfo>();
  const [folder, setFolder] = useState("");

  useEffect(() => {
    void appInfo().then(setInfo);
  }, []);
  useEffect(() => {
    void app.projectsDir().then(setFolder);
  }, [app, settings.projectsDir]);

  const changeFolder = async () => {
    const picked = await pickFolder("Where should new projects go?", folder);
    if (picked) patchSettings({ projectsDir: picked });
  };

  return (
    <main className="page page--narrow">
      <header className="page-header">
        <h1>Settings</h1>
        <div className="page-header__actions">
          <Button variant="primary" onClick={app.back}>
            Done
          </Button>
        </div>
      </header>

      <section className="panel">
        <h2>
          Theme <Info hint="settings.theme" />
        </h2>
        <Pills
          label="Theme"
          value={settings.theme}
          options={THEME_CHOICES.map((t) => ({ ...t }))}
          onChange={(theme) => patchSettings({ theme })}
        />
        <p className="muted">Auto follows your computer’s light or dark setting.</p>
      </section>

      <section className="panel">
        <h2>
          Who writes? <Info hint="settings.writer" />
        </h2>
        <p className="muted">Your choice is saved. No writer is connected yet.</p>
        <RadioGroup
          name="writer"
          value={settings.writer}
          options={WRITER_CHOICES.map((c) => ({ ...c }))}
          onChange={(writer) => patchSettings({ writer })}
        />
      </section>

      <section className="panel">
        <h2>
          Who draws? <Info hint="settings.artist" />
        </h2>
        <p className="muted">
          The usual choice. Next to every “Draw” button you can choose differently. Shots take
          uploaded pictures until v0.3.
        </p>
        <RadioGroup
          name="artist"
          value={settings.artist}
          options={ARTIST_CHOICES.map((c) => ({ ...c }))}
          onChange={(artist) => patchSettings({ artist })}
        />
        <h3>ComfyUI on this computer</h3>
        <ComfyPanel />
      </section>

      <section className="panel">
        <div className="row row--between">
          <span>
            Show advanced options <Info hint="settings.advanced" />
          </span>
          <Switch
            label="Show advanced options"
            checked={settings.showAdvanced}
            onChange={(showAdvanced) => patchSettings({ showAdvanced })}
          />
        </div>
        {settings.showAdvanced && (
          <dl className="facts">
            <dt>New projects go to</dt>
            <dd>
              <code>{folder}</code>
              <div className="row">
                <Button onClick={() => void changeFolder()}>Change folder…</Button>
                {settings.projectsDir && (
                  <Button onClick={() => patchSettings({ projectsDir: "" })}>
                    Use the default
                  </Button>
                )}
              </div>
            </dd>
            <dt>App data (settings, studio library)</dt>
            <dd>
              <code>{info?.dataDir}</code>
            </dd>
            <dt>Version</dt>
            <dd>
              {info?.version} · project file format {PROJECT_SCHEMA_VERSION}
            </dd>
            <dt>Updates</dt>
            <dd>This version does not check for updates and never goes online.</dd>
          </dl>
        )}
      </section>
    </main>
  );
}
