<p align="center">
  <picture>
    <source media="(prefers-color-scheme: light)" srcset="src/assets/brand/Alisketra_Studio_Light.png" />
    <img src="src/assets/brand/Alisketra_Studio_Dark.png" alt="Alisketra Studio logo: a letter A wrapped in a film strip around a play button" width="112" />
  </picture>
</p>

<h1 align="center">Alisketra Studio</h1>

> 🚧 **Under construction.** Alisketra Studio is in early development
> (v0.1: app shell only). AI writing, image generation and narration
> are coming next. Things will change often, so expect rough edges.
>
> Follow the progress on Instagram [@alisketra](https://instagram.com/alisketra).

<p align="center">
  A free, open-source desktop app for <b>narrated, frame-style animated series and reels</b> (still illustrated frames plus
  narration), for Windows and macOS.<br />
  Offline, no account, no telemetry.
</p>

<p align="center">
  <a href="https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml"><img alt="Build" src="https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml/badge.svg?branch=main" /></a>
  <a href="LICENSE"><img alt="License: MIT" src="https://img.shields.io/badge/license-MIT-blue" /></a>
  <img alt="Platform: Windows and macOS" src="https://img.shields.io/badge/platform-Windows%20%7C%20macOS-0078D6" />
</p>

<h3 align="center"><a href="https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml?query=branch%3Amain">⬇ Download the latest build</a></h3>

## Download

There are no releases yet. Every change to `main` is built on GitHub: open the
[latest builds](https://github.com/Second-Dawn-Lab/alisketra-studio/actions/workflows/build.yml?query=branch%3Amain),
click the newest green run, and take a file under **Artifacts** at the bottom of the page. GitHub only offers these
downloads to signed-in users and deletes them after the repository's retention period (90 days unless changed).

| Artifact                                | Contains                               |
| --------------------------------------- | -------------------------------------- |
| `alisketra-studio-windows-x64-<commit>` | The Windows installer (current user)   |
| `alisketra-studio-macos-arm64-<commit>` | The disk image for Apple Silicon (dmg) |

- **Requirements:** 64-bit Windows with Microsoft's WebView2, or a Mac with Apple Silicon.
- **The builds are not code signed**, so both systems warn before the first start.
  - Windows: **"Windows protected your PC"** → **More info** → **Run anyway**.
  - macOS usually calls a downloaded unsigned app "damaged". Drag it to Applications, then run
    `xattr -dr com.apple.quarantine "/Applications/Alisketra Studio.app"` in Terminal.
- **Updates:** this version does not check for updates.

## Features

Version 0.2 is in progress: actors and styles are drawn with ComfyUI. There is no writing AI or voice engine yet.

- **Projects:** series, single short, reel, documentary or movie, framed for YouTube (16:9), Reels or TikTok (9:16).
- **Writing:** season story, episode cards, and for each episode a story and a script with narration lines.
- **Storyboard:** scenes and shots you drag into order; upload a picture for each shot.
- **Studio library**, shared by all projects:
  - **Styles:** seven built-in styles (from doodle to photorealistic), and your own: describe it, test it on a style
    board, save versions.
  - **Actors:** a casting photoshoot. Describe the actor with must-have features, or turn a photo of yourself into one;
    choose the photoshoot outfit, pick a master picture from candidates, draw the views, make the expressions from the
    close-up portrait, check consistency in four test poses, approve. The ages to choose from are adult ones.
- **Redo** with "What should change?": a quick edit of the picture or a redraw with your instruction. The new version
  appears next to the old one.
- **The outfit follows the master picture:** picking an edited picture as master (or quick-editing the master) asks for
  the new outfit words. Sheet and test pictures in the old outfit are marked **Old outfit** with a one-click Redraw;
  nothing is deleted or redrawn by itself.
- **Hints:** the small "i" next to a field says what it is for, with an example.
- **Cast:** characters played by your actors, each with a wardrobe and a costume test in the project's style.
- **Places** with fixed facts and reference pictures, and a story bible.
- **Side chat:** "Ask the studio" shows what an AI would read; it is not connected yet.
- **Themes:** dark, light ("sketchbook") or following the system.
- **Autosave:** everything saves as you go. Ctrl/Cmd+S, closing the window and Quit on macOS write immediately. Quit from
  the macOS Dock, logging out and shutting down do not ask the app first; they can lose the last fraction of a second of
  typing.
- **Coming next:** place, prop and sandbox drawing; AI writing, shot generation and narration. The Voice and Preview
  tabs are placeholders.

## Project files

A project is a **folder** while you work on it. To share or back it up, **Export project** writes one file:

| Format                                    | What it is                                                     |
| ----------------------------------------- | -------------------------------------------------------------- |
| Alisketra project (`.alisketra`), default | A zip of the project folder. Double-clicking it opens the app. |
| Plain zip (`.zip`)                        | The same zip with the usual ending, for any unzip tool.        |

**Import** takes either. It always makes a new project folder and never overwrites one.

**Double-clicking an `.alisketra` file** (after installing the app; `pnpm tauri dev` registers nothing) starts the app
or brings the running one forward. The first time, the project is imported and opened. If you already have that project
in your recent list, the app asks whether to open yours or to import the file as a second copy.

Folders and export files share the `.alisketra` ending, and one location cannot hold both under one name. That is why
Export suggests the Downloads folder.

## Drawing with ComfyUI

Next to every Draw and Test button you choose who draws: **ComfyUI (this PC)** or **Upload** your own picture (a cloud
service comes later), and you see what the engine is doing: **Off**, **Warming up**, **Ready** or **Drawing 2 of 12**.

**You do not start or stop anything.** Set the ComfyUI folder under **Settings → Who draws?** once. Then:

- pressing Draw starts ComfyUI if it is off (about a minute);
- after 5 minutes without drawing (a setting) the app stops it, which frees its memory;
- if it crashes or hangs, the app restarts it once and goes on with the queue; only if that fails too does it ask you;
- a ComfyUI the app left behind (after a crash) is recognised at the next start and ended;
- closing the app stops its ComfyUI.

The app ends only a ComfyUI it started. One you start yourself is used as it is; if another copy from the same folder
blocks the address and does not answer, the app asks before closing it. **Test connection** shows the graphics card and
lists any missing model or custom node. Starting and stopping by hand is under the advanced options. ComfyUI needs:

- the custom node [ComfyUI-GGUF](https://github.com/city96/ComfyUI-GGUF);
- Qwen-Image-Edit-2511 (GGUF), the Qwen2.5-VL-7B text model with its `mmproj` file, the Qwen image VAE and the 4-step
  Lightning LoRA. Other file names can be set under advanced options. If the models are outside the ComfyUI folder, an
  `extra_model_paths.yaml` inside or next to it is found by itself; otherwise the app asks for it.

The workflows are JSON templates in [`src/data/engines/comfy/templates`](src/data/engines/comfy/templates). Pictures
are drawn one at a time; the queue in the top bar shows them. The app never asks ComfyUI to unload its models (ComfyUI
0.46 with the GGUF loader crashes when asked); stopping it frees the memory. Every picture shows where it came from.
Once a picture is in the app, the app removes the copy in ComfyUI's `output/alisketra` folder and the reference
pictures it put into ComfyUI's input folder. It deletes only files it made, and only when their content matches its own
copy.

**Style references** (up to four pictures without people) are looked at for the style board only. Real scenes, and "Test
with my own scene", are drawn from the style's words, because a model that is shown pictures tends to copy what is in
them. The app does not check pictures for people itself.

Opening a project or the studio library from an earlier version upgrades it. The database as it was is kept next to it
(`project.v1-backup.db`, `library.v3-backup.db`, …), because the earlier version cannot open an upgraded one.

**Later:**

- drawing on a GPU in another computer (for now the app only talks to a ComfyUI on this computer);
- training a style LoRA from 10–20 example images, which is the proper way to teach a style that words cannot describe;
- an optional **censored mode** (a general filter), planned for the polishing phase before release; its test scenarios
  are still to be collected;
- an **Audition** section: try actors in different outfits and test scenes, including several actors together to judge
  pairings;
- the full terms and conditions (the “Terms of use” link shows a placeholder until then).

## Actors from photos, and what is refused

A photo can be used in three ways:

- **Inspiration:** a new person, loosely inspired by it.
- **Keep the likeness:** the person in the photo, with the age, build and look you describe.
- **Transform my photo:** upload the face from the front (a side and a full-body photo help), choose how close to stay
  (Close or Stylised). The app removes the photos' backgrounds, then draws four versions to pick from. It
  cannot read hair, beard or glasses from a photo: describe what matters. Without a full-body photo, the body follows the
  height and body type you set.

Before a photo is used for **Keep the likeness** or **Transform my photo**, you confirm that it is you or someone who
agreed, and that you are responsible for how the actor is used. The date of that confirmation is saved in your studio
library only. Photos and the pictures without background never go into projects or their exports. An actor drawn from a
photo is marked **From a real photo** for good, and its projects carry the mark.

**Clothes are not filtered.** Everyday clothes and swimwear can be asked for, for every actor, from a photo or not. The
ages to choose from are Young adult (18–25), Adult, Middle-aged and Senior; actors saved with a younger age by an earlier
version became young adults.

**Refused**, by a check of the words that go into every picture; no setting turns this off:

- nudity and sexual content, underwear and lingerie included, for any actor, scene or style;
- the same together with words about a child or a young age, which the message says;
- for an actor once saved as under eighteen who was ever described or drawn in such words: everything.

A picture that was asked for in such words is not drawn from again. The message names the field to change; with advanced
options on, it also names the words found and their list. This is a list of words: it catches plain wording, not every
wording, and it does not look at pictures you upload or at what the model draws.

### The word lists

| File                                                 | What it holds                        |
| ---------------------------------------------------- | ------------------------------------ |
| [`safety/nudity-words.txt`](safety/nudity-words.txt) | Nudity and sexual words and phrases  |
| [`safety/age-words.txt`](safety/age-words.txt)       | Words about a child or a young age   |
| [`safety/test-cases.txt`](safety/test-cases.txt)     | Prompts that must pass or be refused |

One word or phrase per line, `#` for comments, whole words only, capitals ignored; the head of each list explains
`word*`, `[a|b]` and `!allowed phrase`. The lists are built into the app, so a change needs a new build (a running
development build picks it up when you save). There is no copy outside the app that overrides them. `pnpm test`, here
and in the build on GitHub, runs every line of the test cases; add a case with each change. With an empty list nothing
can be drawn.

## Privacy and offline use

Everything stays on your computer: no account, no telemetry, no update check. Fonts are part of the app. The only
network traffic is to a ComfyUI **on this computer** (a loopback address such as `127.0.0.1:8188`), made by the app's
Rust side; a ComfyUI the app starts runs with its online nodes and model downloads switched off.

| What                                      | Where                                                                                                                                         |
| ----------------------------------------- | --------------------------------------------------------------------------------------------------------------------------------------------- |
| A project                                 | A folder `<Name>.alisketra/`: `project.db` (SQLite) and `assets/`                                                                             |
| New and imported projects                 | `Documents/Alisketra Studio/` (change it under Settings → advanced options)                                                                   |
| Settings, recent projects, studio library | `%AppData%\SecondDawn\alisketra-studio\` on Windows, `~/.local/share/SecondDawn/alisketra-studio/` on macOS (the shared `dawn-core` location) |

## Contributing

Bug reports, ideas and pull requests are welcome:
[open an issue](https://github.com/Second-Dawn-Lab/alisketra-studio/issues) and see
[CONTRIBUTING](https://github.com/Second-Dawn-Lab/.github/blob/main/CONTRIBUTING.md) and the
[Code of Conduct](CODE_OF_CONDUCT.md). To report a vulnerability, follow [SECURITY.md](SECURITY.md).

<details>
<summary><b>Build from source</b></summary>

### Prerequisites

Node.js 24+ (the tests run TypeScript directly on Node's built-in SQLite), [pnpm](https://pnpm.io), Rust (stable) and the
[Tauri prerequisites](https://tauri.app/start/prerequisites/): Visual Studio Build Tools (Desktop development with C++)
on Windows, Xcode Command Line Tools on macOS.

### Get the code

Alisketra Studio uses the shared code in [`dawn-core`](https://github.com/Second-Dawn-Lab/dawn-core), which must sit
**next to** this folder (the version in `dawn-core.ref`).

```text
SecondDawn/
  dawn-core/
  alisketra-studio/     <- this repo
```

```bash
git clone https://github.com/Second-Dawn-Lab/dawn-core
git clone https://github.com/Second-Dawn-Lab/alisketra-studio
cd dawn-core && pnpm install
cd ../alisketra-studio && pnpm install
```

### Run and check

```bash
pnpm tauri dev      # or run-Alisketra.bat on Windows
pnpm lint && pnpm typecheck && pnpm test
# one test file: node --import ./node/textImports.js --test tests/safety.test.ts
pnpm build          # the Rust commands need the front end built once
cargo fmt -p alisketra-studio --check
cargo clippy --workspace --all-targets && cargo test --workspace
```

[`run-Alisketra.bat`](run-Alisketra.bat) checks that pnpm and `dawn-core` are there, that the app is not already running
and that port 1420 is free, runs `pnpm install` if `node_modules` is missing, and starts the app with a low-memory Cargo
setup (`CARGO_BUILD_JOBS=2` unless you set your own). It does not run `pnpm install` in `dawn-core`.

### Build the installer

```bash
pnpm tauri build
```

The result is in `target/release/bundle/`: an NSIS installer on Windows, an `.app` and `.dmg` on macOS. Build each
platform on that platform.

[`.github/workflows/build.yml`](.github/workflows/build.yml) does this on every push and pull request to `main`, and by
hand (Actions → Build → Run workflow): on Windows and macOS it checks out `dawn-core` at the version in `dawn-core.ref`,
runs the checks above and uploads the installers. `dawn-core` is public, so no secret is needed.

### Updating dawn-core

CI checks out the `dawn-core` commit or tag named in [`dawn-core.ref`](dawn-core.ref), so builds are reproducible. To
move to a newer `dawn-core`: test locally against it, then put its commit SHA or tag in `dawn-core.ref` and commit that
together with any changes the new version needs.

### Layout

```text
safety/                The word lists of the safety check and their test cases
src/
  data/                The data and service layer. Plain TypeScript: no React, no Tauri (ESLint enforces it).
    types.ts             The data model
    database.ts          The interfaces a platform implements: Database, AssetStore, Host
    schema.ts            Tables, schema_version and migrations
    repo/                Reading and changing episodes, script, storyboard, cast, actors, styles, places, bible
    services/            Create / open / export / import, drawing jobs, actor sync, the example project
    styles/              The built-in styles
    jobs/                The drawing queue
    ai/                  getAiContext() and the assistant stand-in
    engines/             Seams for image and voice engines
    saveQueue.ts         Autosave
    settings.ts          App settings and the recent projects list
  platform/tauri.ts    The only front-end file that talks to Tauri
  app/                 App state, routes, hooks
  screens/             One file per screen (project/ and episode/ hold the screens inside a project)
  components/          Top bar, logo, mascot, dialogs, small shared pieces
  theme/               tokens.css (all colours and fonts) and app.css
  assets/brand/        The logos, one per theme (the app icon is generated from the dark one)
  assets/styles/       The preview boards of the built-in styles
node/nodeHost.ts       Runs src/data outside the app, on node:sqlite
tests/                 Data layer tests
src-tauri/src/         Rust: SQL bridge, asset files, project zips, settings, opening files, quitting
src-tauri/Info.plist   macOS only: gives .alisketra files the app's icon
dawn-core.ref          Pinned dawn-core version for CI
```

From `dawn-core` the app uses the `dawn-core` crate (data folder, atomic JSON files), `@seconddawn/ui` (buttons,
dialogs, form controls, theme switching) and `@seconddawn/settings` (the settings store). `@seconddawn/updater` is still
a placeholder there.

### How data is stored

- Paths inside a project are relative (`assets/images/….png`), so a project folder can be moved or copied.
- `meta.schema_version` is stored in every database. To change the format, append a migration step in
  `src/data/schema.ts`; the app refuses projects written by a newer version.
- Export zips the folder with a consistent copy of the database.
- Actors and styles are global. Each project keeps a copy of the actors its characters use (without reference photos)
  and of the style version it picked, so an exported project brings them to another computer. The library wins for actors
  it already knows; deleting an actor sticks, unless you import a project that has them.
- An approved actor version never changes; changing the actor starts a new draft version.
- Autosave: every change goes through one queue. Typing is saved after a 350 ms pause; actions are saved at once.

### Where AI, ComfyUI and MCP plug in

| Feature                       | Seam                                                                                                | To do                                                                                                                                                                         |
| ----------------------------- | --------------------------------------------------------------------------------------------------- | ----------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Writing assistant (side chat) | `Assistant` in `src/data/ai/assistant.ts`; used by `screens/project/ChatPanel.tsx`                  | Implement `send()` and choose it from the "Who writes?" setting. The request already carries the context.                                                                     |
| What the AI reads             | `getAiContext(screen, sources)` in `src/data/ai/context.ts`                                         | Returns the label ("Ep 3 › Shot 5") and named text sections for each screen. Bible facts that start in a later episode are left out.                                          |
| Image engines                 | `ImageEngine` in `src/data/engines/image.ts`; ComfyUI in `engines/comfy`, chosen in `app/studio.ts` | A cloud engine implements the same interface and fills in `engine` and `modelLabel` for the badge. A server off this computer needs a change in `src-tauri/src/comfy.rs` too. |
| Narration (TTS)               | `VoiceEngine` in `src/data/engines/voice.ts`; Voice tab in `screens/episode/Placeholders.tsx`       | Add audio files under `assets/audio/`, a migration for their paths, and the tab.                                                                                              |
| MCP server                    | `src/data/index.ts` with `node/nodeHost.ts`                                                         | Wrap the repo functions as MCP tools. `createNodeHost(appDir)` opens the same files the app uses.                                                                             |

Notes for the MCP server:

- It can run on Node as it is (the data layer imports use `.ts` extensions). `nodeHost.ts` does not zip projects;
  export and import live in `src-tauri/src/archive.rs`.
- The app reads again after its own changes only. If an MCP server writes while the app is open, the app needs a signal
  to refresh (for example a file watcher, or hosting the server inside the app).

### App icon

```bash
pnpm tauri icon src/assets/brand/Alisketra_Studio_Dark.png
```

This also writes `android/` and `ios/` folders into `src-tauri/icons`; the app targets neither, so delete them.

</details>

## License

Alisketra Studio is MIT licensed. See [LICENSE](LICENSE). The bundled fonts, Nunito and Caveat, are under the SIL Open
Font License 1.1.

## Part of Second Dawn

Alisketra Studio is a [Second Dawn](https://github.com/Second-Dawn-Lab) app. Second Dawn builds free, open-source desktop
apps that run on your own computer. Also from Second Dawn: [Owl-L](https://github.com/Second-Dawn-Lab/owll), an offline
translator, and [Snipmunk](https://github.com/Second-Dawn-Lab/snipmunk), a screenshot clipboard.
