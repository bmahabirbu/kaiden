# Demo videos

Turns a scripted walkthrough of the application into a short tutorial video: narrated,
subtitled, with the slow parts sped up and a visible cursor. No manual recording or editing.
Once a demo is written, every rerun is plain scripts with no AI calls, so a new build
regenerates all videos for free. Claude is only needed to write a demo, review one, or repair
one that broke (see `.agents/skills/demo-video/SKILL.md`).

```bash
pnpm run test:e2e:build        # build the application (dev mode), once and after app changes
pnpm demo all add-a-skill      # record it, then turn the recording into a video
open tests/demos/out/add-a-skill/add-a-skill-v*.mp4
```

You need a container engine (Podman by default, `CONTAINER_ENGINE=docker` works too). Nothing
else: `pnpm install` brings no video tooling.

## Two halves

| Half         | Where it runs                                   | What it holds                                      |
| ------------ | ----------------------------------------------- | -------------------------------------------------- |
| **Recorder** | On your machine, next to the application        | Playwright, which the e2e tests already use        |
| **Studio**   | In a container (`studio/`, image `demo-studio`) | ffmpeg, the Kokoro voice model, a headless browser |

The recorder drives the real application and writes `raw.webm` and `record.json`. The studio
turns those and the script into the video. It knows nothing about the application, so the same
image serves any Electron app.

The first run builds the image from `studio/` (a few minutes, about 1.8 GB); later runs reuse
it. Set `DEMO_STUDIO_IMAGE` to a published image to pull it instead of building. The studio's
code is mounted from the checkout, so editing `studio/src` needs no rebuild.

**Without a container:** install ffmpeg, run `npm ci && npx playwright install --only-shell chromium`
in `studio/`, and add `--local` to any command (or set `DEMO_STUDIO=local`).

## Commands

`pnpm demo <command> [demo...]`; with no names a command runs on every demo.

| Command        | Does                                                                                           |
| -------------- | ---------------------------------------------------------------------------------------------- |
| `rehearse`     | Runs the steps as fast as they go, no video: seconds to learn whether the actions still work   |
| `record`       | Runs the steps on camera and writes `out/<demo>/raw.webm` and `record.json`                    |
| `build`        | Studio: sync, voice, plan, subs, render, check. Use it alone after editing a script            |
| `all`          | `record`, then `build`; pass/fail summary in `out/report.json`, exit code 1 if any demo failed |
| `check`        | Runs the checks again and extracts the review frames                                           |
| `approve`      | Marks a demo's review frames as looked at (`demos/<demo>.approved.json`, committed)            |
| `studio-image` | Builds the studio image from `studio/`                                                         |

The application's output while recording goes to `out/record.log`; `--verbose` shows it instead.

### What the studio does

| Stage    | Does                                                                                                                        | Writes                                       |
| -------- | --------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------- |
| `sync`   | Finds the recorder's two sync markers in the video and maps every step time onto it                                         | `events.json`                                |
| `voice`  | Speaks each line with Kokoro-82M on the CPU, offline; cached by text and voice in `.cache/voice`. `voice: none` skips it    | `voice.json`                                 |
| `plan`   | Show steps at 1×, each line placed around its step's click; waits squeezed to about 2 s under a label; freezes trimmed      | `edl.json`                                   |
| `subs`   | Subtitles from the narration, two lines of at most 42 characters, moved to the top when the cursor works at the bottom      | `subtitles.srt`, `cues.json`                 |
| `render` | One ffmpeg pass: cut, speed up, hold, overlay labels, subtitles and end card, mix narration at −16 LUFS, encode H.264 + AAC | `<demo>-v<version>.mp4`, `.srt`, `thumb.png` |
| `check`  | Errors: overlapping narration, no sound. Warnings: length off target, silence over 3 s, a still frame over 6 s              | `qa.json`, `qa/*.png`                        |

Only errors fail a build. Warnings are for a person to weigh and are listed in the report.

### When a recording fails

The last good video stays where it is. The failed attempt goes to `out/<demo>/failed/` with
`record.json` (its `error` names the step), `failure.aria.yml` (the page as text) and
`failure.png`. Fix the step, check it with `rehearse`, then record again.

## Writing a demo

A demo is two files with the same name:

- **`demos/<name>.md`, the script**, written by a person: a title, then under `## Script` one
  `### step-id` per step with what the voice says. No code. Start from `script-template.md`.
- **`demos/<name>.demo.ts`, the actions**: the same steps, in the same order, as Playwright
  code. Touched again only when the UI changes.

```markdown
---
title: Add a skill to Kaiden
target: 35
---

## Script

### open-skills

Open the Skills tab. | It lists every skill Kaiden knows.

### provision

Label: Starting the sandbox
```

- **`|` is where the step's click lands.** The words before it play with the cursor resting on
  its target; the click happens; the words after it start a beat after the new screen appears.
  A line without `|` starts as the click happens.
- **`Label:`** is the text shown on a `wait` step (a slow operation the video speeds up).
- **Settings:** `title` is required. `target` (seconds) is optional and only produces a warning
  when the video is more than 10% off. `voice` is a Kokoro voice (default `af_heart`) or `none`
  for a silent video with subtitles.
- Everything else under a step is spoken; notes go in `<!-- -->`. Other sections of the file
  are free text and ignored.

In the actions file, `show(id, action)` is a step viewers watch and `wait(id, action)` a slow
one. `ctx.click`, `ctx.type` and `ctx.hover` move the cursor on camera. `requires` lists what
the machine must have (checked before the application starts), `setup` resets state and
`cleanup` removes what the demo created, off camera. Product terms the voice gets wrong go in
`pronunciations.json`. The full rules are in `.agents/skills/demo-video/SKILL.md`.

| Demo                   | What it shows                                                              | Needs                                 |
| ---------------------- | -------------------------------------------------------------------------- | ------------------------------------- |
| `add-a-skill`          | Create a skill from Settings > Skills (about 35 s)                         | Nothing beyond the application        |
| `sandbox-creation-101` | Create a basic agent sandbox and what each wizard step means (about 2 min) | Podman machine, Ollama with `qwen2.5` |

## Reviewing a video

`check` saves two small frames per narration line in `out/<demo>/qa/`, listed in `qa.json` with
the line each one belongs to. Look at them once, then `pnpm demo approve <demo>`. After that,
`qa.json` marks each frame `changed: true` or `false` against the approved ones, so a rebuild
after an application change only needs the changed frames looked at.

## How the timing works

Playwright doesn't say when its video starts. The recorder flashes a small magenta square in
the corner after start-up and after the last step; `sync` finds both in the video and maps
every step time through them.

The small delays are deliberate: they let a viewer see something before hearing about it.
The cursor rests on its target for 0.2 s before the click. The words after a click start 0.4 s
after the screen actually changes (found with ffmpeg's scene score, searching from the click),
or 0.9 s after the click when nothing visible changes. A step with no click starts its words
0.4 s in. All of them are in `PLAN` in `studio/src/plan.ts`.

## Recording another application

Everything specific to the application is in `app.ts`: how to launch it, its page objects, its
name. To record another Electron app (Podman Desktop, for one), replace that file with one that
implements the same `DemoApp` interface; the recorder, the studio and the script format stay
the same.
