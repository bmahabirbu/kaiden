/**********************************************************************
 * Copyright (C) 2026 Red Hat, Inc.
 *
 * Licensed under the Apache License, Version 2.0 (the "License");
 * you may not use this file except in compliance with the License.
 * You may obtain a copy of the License at
 *
 * http://www.apache.org/licenses/LICENSE-2.0
 *
 * Unless required by applicable law or agreed to in writing, software
 * distributed under the License is distributed on an "AS IS" BASIS,
 * WITHOUT WARRANTIES OR CONDITIONS OF ANY KIND, either express or implied.
 * See the License for the specific language governing permissions and
 * limitations under the License.
 *
 * SPDX-License-Identifier: Apache-2.0
 ***********************************************************************/

// The recorder. One Playwright test per demo: launch the application with a fresh profile, run
// the demo's steps with a visible cursor, and write raw.webm plus record.json. It needs
// Playwright and nothing else: the studio does everything after this.
// Run through `node src/cli.ts record [name]`, which sets DEMOS and the virtual screen.
//
// A recording that passes replaces out/<name>/. One that fails goes to out/<name>/failed/ and
// leaves the last good recording and its video alone. A rehearsal (DEMO_REHEARSE=1) runs the
// same steps as fast as they go, without video, and reports in out/<name>/rehearsal/.

import { mkdir, rename, rm, writeFile } from 'node:fs/promises';
import { join } from 'node:path';
import { stripVTControlCharacters } from 'node:util';

import type { ElectronApplication, Locator, Page } from '@playwright/test';

import { app } from '../app.ts';
import {
  OUT_ROOT,
  outDir,
  type Point,
  type RecordedStep,
  type RecordFile,
  run,
  VIDEO,
  WINDOW,
  writeJson,
} from '../studio/src/project.ts';
import { installFakeCursor } from './cursor.ts';
import type { DemoContext, DemoDefinition } from './define.ts';
import { ATTEMPT_FOLDERS, listDemoNames, loadDemoActions } from './demo.ts';
import { hideSyncMarker, showSyncMarker, SYNC_MARKER_MS } from './markers.ts';

const { test, expect } = app;

const SHOW_SETTLE_MS = 800;
/** The cursor rests on its target this long before clicking, so viewers see what is clicked. */
const REST_BEFORE_CLICK_MS = 200;
const WINDOW_APPEAR_TIMEOUT_MS = 60_000;

const rehearsal = process.env.DEMO_REHEARSE === '1';
const selected = process.env.DEMOS ? process.env.DEMOS.split(',').filter(Boolean) : await listDemoNames();

test.describe.configure({ mode: 'serial' });

for (const name of selected) {
  test(name, async () => {
    await recordDemo(name);
  });
}

/** Fail in a second, with what to do about it, when the machine lacks something the demo needs. */
async function checkRequirements(demo: DemoDefinition): Promise<void> {
  const missing: string[] = [];
  for (const requirement of demo.requires ?? []) {
    const result = await run('sh', ['-c', requirement.check], { allowFailure: true });
    if (result.code !== 0) {
      missing.push(requirement.hint);
    }
  }
  if (missing.length > 0) {
    throw new Error(`This machine is not ready for ${demo.name}: ${missing.join('; ')}`);
  }
}

async function runSetup(demo: DemoDefinition): Promise<void> {
  for (const command of demo.setup ?? []) {
    console.log(`[${demo.name}] setup: ${command}`);
    await run('sh', ['-c', command], { inherit: true });
  }
}

/** Size the window as soon as it exists, so even the startup frames fill the 16:9 video. */
async function sizeWindowWhenItAppears(electronApp: ElectronApplication): Promise<void> {
  const deadline = Date.now() + WINDOW_APPEAR_TIMEOUT_MS;
  while (Date.now() < deadline) {
    const sized = await electronApp.evaluate(({ BrowserWindow }, size) => {
      const window = BrowserWindow.getAllWindows().find(candidate => !candidate.isDestroyed());
      if (!window) {
        return false;
      }
      window.setContentSize(size.width, size.height);
      window.center();
      return true;
    }, WINDOW);
    if (sized) {
      return;
    }
    await new Promise(resolve => setTimeout(resolve, 100));
  }
  throw new Error(`No window appeared within ${WINDOW_APPEAR_TIMEOUT_MS}ms`);
}

/** The current step's cue: set by ctx.cue(), or by the step's first click. Times are clock milliseconds. */
interface CueState {
  at?: number;
  /** When the click that set the cue was sent. */
  click?: number;
  cursor?: Point;
}

/** Where the visible cursor is, in CSS pixels. */
interface Pointer {
  x: number;
  y: number;
}

function toPoint(pointer: Pointer): Point {
  return {
    x: Math.round((pointer.x / WINDOW.width) * 1000) / 1000,
    y: Math.round((pointer.y / WINDOW.height) * 1000) / 1000,
  };
}

function createContext(page: Page, electronApp: ElectronApplication, cue: CueState, pointer: Pointer): DemoContext {
  const glideTo = async (x: number, y: number): Promise<void> => {
    if (rehearsal) {
      await page.mouse.move(x, y);
    } else {
      const distance = Math.hypot(x - pointer.x, y - pointer.y);
      const frames = Math.round(Math.min(36, Math.max(10, distance / 22)));
      const from = { ...pointer };
      for (let i = 1; i <= frames; i++) {
        const t = i / frames;
        const eased = t < 0.5 ? 2 * t * t : 1 - (-2 * t + 2) ** 2 / 2;
        await page.mouse.move(from.x + (x - from.x) * eased, from.y + (y - from.y) * eased);
        await page.waitForTimeout(12);
      }
    }
    pointer.x = x;
    pointer.y = y;
  };

  const glideToLocator = async (target: Locator): Promise<void> => {
    await expect(target).toBeVisible();
    await target.scrollIntoViewIfNeeded();
    const box = await target.boundingBox();
    if (!box) {
      throw new Error(`No bounding box for ${target}`);
    }
    await glideTo(box.x + box.width / 2, box.y + box.height / 2);
  };

  const click = async (target: Locator): Promise<void> => {
    await glideToLocator(target);
    // The cue is when the cursor arrives: always before the click, whatever the click changes.
    const setsCue = cue.at === undefined;
    if (setsCue) {
      cue.at = Date.now();
      cue.cursor = toPoint(pointer);
    }
    if (!rehearsal) {
      await page.waitForTimeout(REST_BEFORE_CLICK_MS);
    }
    if (setsCue) {
      cue.click = Date.now();
    }
    await target.click();
  };

  return {
    ...app.pages(page),
    page,
    electronApp,
    expect,
    click,
    hover: glideToLocator,
    glideTo,
    type: async (target, text): Promise<void> => {
      await click(target);
      await target.fill('');
      if (rehearsal) {
        await target.fill(text);
      } else {
        await target.pressSequentially(text, { delay: 45 });
      }
    },
    pause: async (ms): Promise<void> => {
      if (!rehearsal) {
        await page.waitForTimeout(ms);
      }
    },
    mockOpenDialog: async (filePaths): Promise<void> => {
      await electronApp.evaluate(({ dialog }, paths) => {
        dialog.showOpenDialog = (() =>
          Promise.resolve({ canceled: false, filePaths: paths })) as typeof dialog.showOpenDialog;
      }, filePaths);
    },
    cue: (): void => {
      cue.at = Date.now();
      cue.click = undefined;
      cue.cursor = toPoint(pointer);
    },
  };
}

/** What the page shows when a step fails: a picture, and its accessibility tree as text, which is cheaper to read. */
async function saveFailure(page: Page, dir: string, demo: string): Promise<void> {
  try {
    await page.screenshot({ path: join(dir, 'failure.png') });
  } catch (error: unknown) {
    console.error(`[${demo}] could not save failure.png:`, error);
  }
  try {
    await writeFile(join(dir, 'failure.aria.yml'), await page.locator('body').ariaSnapshot());
  } catch (error: unknown) {
    console.error(`[${demo}] could not save failure.aria.yml:`, error);
  }
}

async function recordDemo(name: string): Promise<void> {
  // Everything is written to a scratch folder first: the demo's own folder changes only at the end.
  const attempt = join(OUT_ROOT, '.recording', name);
  const videoDir = join(attempt, '.video');
  await rm(attempt, { recursive: true, force: true });
  await mkdir(videoDir, { recursive: true });

  const steps: RecordedStep[] = [];
  const markers: number[] = [];
  let readyAt = 0;
  let appVersion = 'unknown';
  let electronApp: ElectronApplication | undefined;
  let page: Page | undefined;
  let demo: DemoDefinition | undefined;
  let failure: Error | undefined;

  const flashMarker = async (target: Page): Promise<void> => {
    if (rehearsal) {
      return;
    }
    markers.push(await target.evaluate(showSyncMarker));
    await target.waitForTimeout(SYNC_MARKER_MS);
    await target.evaluate(hideSyncMarker);
  };

  try {
    demo = await loadDemoActions(name);
    await checkRequirements(demo);
    await runSetup(demo);

    // Linux has no Retina screen: render at 1.5x so the 1280x720 window fills a 1080p frame sharply.
    const scale = process.env.DEMO_SCALE_FACTOR ?? (process.platform === 'linux' ? '1.5' : undefined);
    electronApp = await app.launch({
      recordVideo: rehearsal ? undefined : { dir: videoDir, size: { width: VIDEO.width, height: VIDEO.height } },
      extraArgs: scale ? [`--force-device-scale-factor=${scale}`] : [],
    });
    await sizeWindowWhenItAppears(electronApp);
    page = await app.firstPage(electronApp);
    appVersion = await electronApp.evaluate(({ app: electron }) => electron.getVersion());
    await page.context().addInitScript(installFakeCursor);
    await page.evaluate(installFakeCursor);
    const pointer: Pointer = { x: WINDOW.width / 2, y: WINDOW.height / 2 };
    await page.mouse.move(pointer.x, pointer.y);
    await flashMarker(page);
    // Start-up runs from the first frame until here; the studio turns it into a wait step.
    readyAt = Date.now();

    const cue: CueState = {};
    const ctx = createContext(page, electronApp, cue, pointer);
    for (const step of demo.steps) {
      const start = Date.now();
      cue.at = undefined;
      cue.click = undefined;
      cue.cursor = undefined;
      try {
        await step.action(ctx);
        if (step.type === 'show' && !rehearsal) {
          await page.waitForTimeout(SHOW_SETTLE_MS);
        }
      } catch (error: unknown) {
        await saveFailure(page, attempt, name);
        throw new Error(`Step "${step.id}" failed: ${error instanceof Error ? error.message : String(error)}`, {
          cause: error,
        });
      }
      steps.push({
        id: step.id,
        type: step.type,
        start,
        end: Date.now(),
        cue: cue.at,
        click: cue.click,
        cursorAtCue: cue.cursor,
        cursorAtEnd: toPoint(pointer),
      });
    }
    await flashMarker(page);
  } catch (error: unknown) {
    failure = error instanceof Error ? error : new Error(String(error));
  } finally {
    // Cleanup runs even when a step failed. After the last marker nothing reaches the video:
    // the plan ends at the last step.
    if (demo?.cleanup && electronApp && page && !page.isClosed()) {
      try {
        await demo.cleanup(createContext(page, electronApp, {}, { x: 0, y: 0 }));
      } catch (error: unknown) {
        console.error(`[${name}] cleanup failed:`, error);
        failure ??= new Error(`Cleanup failed: ${error instanceof Error ? error.message : String(error)}`);
      }
    }
    if (electronApp) {
      try {
        await app.close(electronApp);
      } catch (error: unknown) {
        console.error(`[${name}] error closing the app:`, error);
      }
    }
  }

  const video = rehearsal ? undefined : page?.video();
  if (video) {
    await video.saveAs(join(attempt, 'raw.webm'));
  }
  await rm(videoDir, { recursive: true, force: true });

  const record: RecordFile = {
    demo: name,
    product: await app.productName(),
    appVersion,
    video: 'raw.webm',
    recordedAt: new Date().toISOString(),
    passed: !failure,
    // Playwright colours its messages for a terminal; the file is read by people and tools.
    error: failure ? stripVTControlCharacters(failure.message) : undefined,
    rehearsal: rehearsal || undefined,
    readyAt,
    markers,
    steps,
  };
  await writeJson(join(attempt, 'record.json'), record);

  // A recording that passed becomes the demo's folder. Anything else is kept beside the last good one.
  const dir = outDir(name);
  if (!rehearsal && !failure) {
    await rm(dir, { recursive: true, force: true });
    await rename(attempt, dir);
  } else {
    const kept = join(dir, rehearsal ? ATTEMPT_FOLDERS.rehearsal : ATTEMPT_FOLDERS.failed);
    await rm(kept, { recursive: true, force: true });
    await mkdir(dir, { recursive: true });
    await rename(attempt, kept);
  }

  if (failure) {
    throw failure;
  }
}
