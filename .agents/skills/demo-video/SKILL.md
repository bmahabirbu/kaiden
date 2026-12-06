---
name: demo-video
description: >-
  Author, review and repair narrated tutorial videos made by the pipeline in tests/demos
  (Playwright recording on the host, then voice, edit and render in the studio container). Use
  when asked to make a demo or tutorial video, write or edit a tests/demos/demos/*.md script or
  *.demo.ts actions file, review a rendered demo, fix a demo that fails after an application
  change, or turn someone's draft (prose, bullets, a doc) into a demo. Trigger keywords: demo
  video, tutorial video, narration, record a demo, tests/demos.
---

# Demo videos

`tests/demos` turns a scripted walkthrough into a short narrated, subtitled MP4. Recording,
voice, subtitles and rendering are plain scripts: rerunning them costs nothing and gives the
same video. Claude does three jobs: **make** a demo from a brief, **review** a rendered demo,
and **fix** a demo that broke. Read `tests/demos/README.md` for the stages and files.

All commands run from the repository root:

```bash
pnpm demo rehearse <name>   # run the steps fast, no video: do the actions still work?
pnpm demo record <name>     # record against the dev build (pnpm run test:e2e:build first)
pnpm demo build <name>      # sync + voice + plan + subs + render + check, no re-recording
pnpm demo all <name>        # record, then build; report in tests/demos/out/report.json
```

Keep the cost down:

- Iterate on actions with `rehearse` (seconds), not `record`. Record once the rehearsal passes.
- Command output is short on purpose. Read `out/report.json` and `out/<name>/qa.json` for
  results; open `out/record.log` only when the short error is not enough.
- A script-only change needs `build`, never a new recording.
- Warnings (length, silence, still frames) do not fail a build. Report them; do not loop on
  rewriting a script to clear them unless asked.

## The demo file

A demo is two files in `tests/demos/demos/`: the script `<name>.md` (words, written for people;
format in `tests/demos/README.md`) and the actions `<name>.demo.ts`, with the same step ids in
the same order:

```markdown
---
title: Create an agent sandbox
target: 45
---

## Script

### open

Select Create Sandbox. | The wizard has five steps.

### provision

Label: Starting the sandbox
```

```ts
import { defineDemo, show, wait } from '../src/define.ts';

export default defineDemo({
  name: 'create-sandbox', // must match the file names
  setup: ['podman rm -af --filter label=kaiden.demo || true'], // reset state before launch
  steps: [
    show('open', async ctx => {
      await ctx.click(ctx.agentSandboxesPage.createButton);
      await ctx.agentSandboxCreatePage.waitForLoad();
    }),
    wait('provision', async ctx => {
      await ctx.expect(ctx.page.getByText('Running')).toBeVisible({ timeout: 600_000 });
    }),
  ],
});
```

Rules:

- **Two step types.** `show` plays at normal speed under its line. `wait` is anything slow
  (image pulls, sandbox start-up, indexing); the planner squeezes it to about two seconds under
  its `Label:`, so give it a label in the script, not narration.
- **One click per idea, and a `|` where it lands.** A line is placed around its step's cue: the
  moment the cursor arrives for the step's first click (`ctx.cue()` moves it). Words before `|`
  play over the frame before the click; words after it start a beat after the new screen appears. No `|`
  means the line starts with the click: right for "this screen does X" lines. "Select X." lines
  end with `|`. If a step clicks to a new screen and then a line should land on a later change,
  split it into two steps.
- **Import only `../src/define.ts`.** Never import `@playwright/test` or `/@/...` at runtime in a
  demo file (type-only imports are fine): it would load a second copy of Playwright. Use
  `ctx.expect`, and reach page objects through `ctx`.
- **Selectors, in order of preference:** a locator on a page object from
  `tests/playwright/src/model` (through `ctx`); then `getByRole` / `getByLabel`; then visible
  text. If a page object lacks a locator the demo needs, add it to the page object so the e2e
  suite and the demos share it. To expose another page object, add it to `DemoPages` and
  `pages()` in `tests/demos/app.ts`, the one file that knows the application.
- **Act on camera.** Use `ctx.click`, `ctx.type` and `ctx.hover`: they glide the visible cursor.
  Use `locator.fill()` only for long text nobody needs to watch being typed. End each `show`
  step by waiting for its result (a page object's `waitForLoad()` or a `ctx.expect`), so the
  step's last frame shows what the line describes.
- **Narration budget:** about 2.5 words per second. Leave about 2 s for start-up and 2.5 s for
  the end card: a 30 s video carries about 60 words in total. `target` is optional; leave it
  out unless the person asked for a length. Keep each line to one or two short
  sentences that say what the viewer sees, in present tense, and make no claims the screen
  doesn't show. Don't tell viewers to go where they already are: a fresh profile opens on
  Sandboxes.
- **Say what the machine needs.** List tools the demo depends on in `requires`
  (`{ check: 'podman info', hint: 'start the Podman machine' }`): they are checked before the
  application starts. When one is missing, tell the person; never start or install it yourself.
- **Keep the picture moving.** A line longer than the action under it holds a still frame. Over
  6 s the check warns: shorten the line, split the step, or hover what the line talks about.
- **Clean up off camera.** Put removal of what the demo created (a sandbox, a container) in
  `cleanup`: it runs after the last step, even when a step failed, and never reaches the video.
  Reset inputs (folders, images) in `setup` so every run starts the same.
- **Wait on deterministic signals.** Never wait for a model's wording: it varies run to run. Wait
  for a UI signal that the work finished (OpenCode prints `<model> · <seconds>s` under a
  complete reply). For terminals and other UIs that redraw constantly, point with
  `ctx.glideTo(x, y)` at a bounding box instead of hovering an element, and scope locators to
  the visible terminal (`.filter({ visible: true })`): hidden tabs stay in the page.
- **Verify every claim before narrating it.** Check behaviour the line asserts (what a default
  does, whether a folder is copied or shared) in the app or the code, and record the evidence in
  the brief. `sandbox-creation-101.md` is the model to follow.
- **No secrets on screen.** Never type a real API key. Use an obviously fake value, or put the
  credential in place in `setup` and leave the step out of the video.

## Turn a draft into a script

Use when someone hands over a script in their own words: prose, bullet points, a doc, a
transcript of a live walkthrough. The goal is `tests/demos/demos/<name>.md` in the pipeline's
format (start from `tests/demos/script-template.md`) with their words kept wherever possible.

1. Pick the name (lowercase, dashes) and fill the settings block and brief from the draft.
2. Split the draft into steps: one step per thing the viewer watches happen, usually one click
   and the screen it opens. A paragraph covering three screens becomes three steps. Anything
   slow becomes a wait step with a `Label:` and no narration.
3. Place each `|`. Instructions ("Select Create.") go before it; descriptions of the screen the
   click opens go after it, or the line has no `|`. Put it between sentences, never mid-sentence.
4. Keep the writer's wording. Change it only to split a line at a click, or because the app
   doesn't do what the line says: check every claim in the app or the code (see the rules
   above) and record the evidence under "What viewers need to know".
5. Continue with "Make a demo" from step 2 to write the actions, record and build.
6. Report back with the script and a list of every change from the draft and why (split,
   shortened, corrected), so the writer can push back on any of them.

## Make a demo

1. Read `tests/demos/demos/<name>.md` (brief and script). If none exists, write it with the user
   first: the brief, then a `## Script` with the steps and their lines.
2. Find the locators. Read the page objects in `tests/playwright/src/model` first: most screens
   are covered. Only when they are not enough, start the dev build with a debugging port and
   look at the live app (`npx @playwright/mcp@latest --cdp-endpoint http://localhost:9222`):

   ```bash
   pnpm run test:e2e:build   # once, or after app changes
   ELECTRON_IS_DEV=1 KAIDEN_HOME_DIR="$(mktemp -d)" node_modules/.bin/electron . --remote-debugging-port=9222
   ```

   Pick the page whose URL ends in `renderer/dist/index.html` (not DevTools). The fresh profile
   starts on the welcome screen: choose Skip.

3. Write `<name>.demo.ts` with one action per script step, following the rules above.
4. `pnpm demo rehearse <name>` until it passes. A failure leaves
   `out/<name>/rehearsal/failure.aria.yml`: the page as text, with the accessible names to
   target. Read that before the screenshot.
5. `pnpm demo all <name>`, then review the video as below before handing it over.

## Review a demo

1. Read `tests/demos/out/<name>/qa.json`: the checks, then `frames`, two per line (`start`,
   just after its first words, and `end`, as it finishes), each with the line it belongs to.
2. If `approved` is true, open only the frames with `changed: true`. Otherwise open them all
   (they are 960 px wide). Compare each with its `say` line. The `start` frame must already
   show the screen the line opens with (a `|` line shows the screen before the click). Report
   each mismatch: a different screen than the line describes, an error message or dialog, an
   element the line mentions that isn't visible, a spinner or empty state where content is
   promised, a subtitle over what the line points at.
3. Report a table of line, frame and verdict, then the checks and warnings. Fix narration or
   steps only when asked; otherwise say what to change.
4. When the person accepts the video, run `pnpm demo approve <name>` and keep
   `demos/<name>.approved.json` with the demo: later reviews only look at frames that changed.

## Fix a demo

Use when `pnpm demo all` lists the demo as failed, or when its frames changed after a release.

1. Read `tests/demos/out/<name>/failed/record.json` (`error` names the failing step) and
   `failed/failure.aria.yml` (the page as text when it failed). Open `failed/failure.png` only
   if the text does not explain it. The last good video is still in `out/<name>/`.
2. Find what changed: a renamed button, a moved tab, a new confirmation dialog, a slower
   operation. The snapshot usually shows it; `git log` on the component confirms it.
3. Fix the smallest thing: a page object locator (also fixes the e2e suite), a step's action,
   or a `show` step that should now be a `wait`. Update the script only if the screen it
   describes changed.
4. `pnpm demo rehearse <name>` until it passes, then `pnpm demo all <name>` and review.
