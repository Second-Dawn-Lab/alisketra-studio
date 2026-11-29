// New project: a name and three questions.

import { Button } from "@seconddawn/ui";
import { useState, type FormEvent } from "react";
import { useApp } from "../app/context.ts";
import { Pills } from "../components/common.tsx";
import { PLATFORMS, PROJECT_KINDS, type Platform, type ProjectKind } from "../data/types.ts";
import {
  EPISODE_CHOICES,
  hasSeasons,
  KIND_LABELS,
  MINUTE_CHOICES,
  PLATFORM_LABELS,
  wizardSummary,
} from "../data/wizard.ts";
import { FieldName, Info } from "../components/Info.tsx";

export function Wizard() {
  const app = useApp();
  const [name, setName] = useState("");
  const [kind, setKind] = useState<ProjectKind>("series");
  const [episodes, setEpisodes] = useState(10);
  const [minutes, setMinutes] = useState(2);
  const [platform, setPlatform] = useState<Platform>("reels");

  const pickKind = (next: ProjectKind) => {
    setKind(next);
    // A sensible frame for the kind; question 3 can still change it.
    if (next === "reel") setPlatform("reels");
    if (next === "movie" || next === "documentary") setPlatform("youtube");
  };

  const submit = (e: FormEvent) => {
    e.preventDefault();
    if (name.trim()) void app.createProject({ name, kind, platform, episodes, minutes });
  };

  return (
    <main className="page page--narrow">
      <h1>New project</h1>
      <p className="muted">A name and three questions.</p>
      <form className="wizard" onSubmit={submit}>
        <div className="field">
          <FieldName hint="project.name">Name</FieldName>
          <input
            aria-label="Name"
            type="text"
            autoFocus
            value={name}
            maxLength={80}
            placeholder="Last Ride"
            onChange={(e) => setName(e.target.value)}
          />
        </div>

        <fieldset>
          <legend>
            1. What are you making? <Info hint="project.kind" />
          </legend>
          <Pills
            label="What are you making?"
            value={kind}
            options={PROJECT_KINDS.map((k) => ({ value: k, label: KIND_LABELS[k] }))}
            onChange={pickKind}
          />
        </fieldset>

        <fieldset>
          <legend>2. How big?</legend>
          <div className="wizard__sizes">
            {hasSeasons(kind) && (
              <div>
                <p className="muted">
                  Episodes <Info hint="project.episodes" />
                </p>
                <Pills
                  label="Episodes"
                  value={episodes}
                  options={EPISODE_CHOICES.map((n) => ({ value: n, label: String(n) }))}
                  onChange={setEpisodes}
                />
              </div>
            )}
            <div>
              <p className="muted">
                {hasSeasons(kind) ? "Minutes per episode" : "Minutes"}{" "}
                <Info hint="project.minutes" />
              </p>
              <Pills
                label="Minutes"
                value={minutes}
                options={MINUTE_CHOICES.map((n) => ({ value: n, label: `${n} min` }))}
                onChange={setMinutes}
              />
            </div>
          </div>
        </fieldset>

        <fieldset>
          <legend>
            3. Where will it go? <Info hint="project.platform" />
          </legend>
          <Pills
            label="Where will it go?"
            value={platform}
            options={PLATFORMS.map((p) => ({ value: p, label: PLATFORM_LABELS[p] }))}
            onChange={setPlatform}
          />
        </fieldset>

        <p className="summary" aria-live="polite">
          {wizardSummary({ kind, platform, episodes, minutes })}
        </p>

        <div className="row">
          <Button type="submit" variant="primary" disabled={!name.trim() || app.busy}>
            Create project
          </Button>
          <Button onClick={() => app.navigate({ screen: "home" })}>Cancel</Button>
          {!name.trim() && <span className="muted">Give it a name to continue.</span>}
        </div>
      </form>
    </main>
  );
}
