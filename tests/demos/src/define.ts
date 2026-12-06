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

// The authoring surface of a demo's actions. Demo files import only this module and use
// `import type` for everything else. The words live in the demo's script, demos/<name>.md.
//
// Nothing here knows the application: what is specific to it (how to launch it, its page
// objects, its name) is in ../app.ts, the one file to replace to record another Electron app.

import type { ElectronApplication, expect, Locator, Page, test } from '@playwright/test';

import type { DemoPages } from '../app.ts';
import type { StepType } from '../studio/src/script.ts';

/** How the recorder starts the application. */
export interface LaunchOptions {
  /** Where to record the window and at what size. Left out for a rehearsal. */
  recordVideo?: { dir: string; size: { width: number; height: number } };
  /** Command-line switches for the application. */
  extraArgs: string[];
}

/** The application under the camera, as the recorder needs it. Implemented in ../app.ts. */
export interface DemoApp<Pages> {
  /** Playwright's test and expect, from the copy the application's page objects use. */
  test: typeof test;
  expect: typeof expect;
  /** The application's name, shown on the start-up label and the end card. */
  productName(): Promise<string>;
  /** Start the application with a fresh profile. */
  launch(options: LaunchOptions): Promise<ElectronApplication>;
  /** The application's main window, once it is ready for the first step. */
  firstPage(electronApp: ElectronApplication): Promise<Page>;
  close(electronApp: ElectronApplication): Promise<void>;
  /** Page objects handed to every step through its context. */
  pages(page: Page): Pages;
}

/** What a step's action receives. Prefer the camera-friendly helpers over raw locator calls. */
export interface DemoContext extends DemoPages {
  page: Page;
  electronApp: ElectronApplication;
  /** Playwright's expect. Use this one: importing @playwright/test in a demo file loads a second copy. */
  expect: typeof expect;
  /** Glide the visible cursor to the element, then click it. */
  click(target: Locator): Promise<void>;
  /** Glide to the element and rest the cursor on it. */
  hover(target: Locator): Promise<void>;
  /** Glide the cursor to a point in the window, for UIs that redraw too often to target an element (terminals, canvases). */
  glideTo(x: number, y: number): Promise<void>;
  /** Click the field, then type the text a key at a time so viewers can follow it. */
  type(target: Locator, text: string): Promise<void>;
  /** Pause so the result stays on screen. Use sparingly: show steps already end with a short pause. */
  pause(ms: number): Promise<void>;
  /** Answer the next native "open file" dialogs with these paths instead of opening a dialog. */
  mockOpenDialog(filePaths: string[]): Promise<void>;
  /**
   * Mark this moment as the step's cue: where the `|` in its narration lands. Defaults to when
   * the cursor arrives for the step's first click (including the click that starts `type`), or
   * the step's start when it does not click. Call it once, right before the change the narration
   * should line up with.
   */
  cue(): void;
}

export type StepAction = (ctx: DemoContext) => Promise<void>;

/** A step that plays at normal speed under its narration (`show`), or a slow one the editor speeds up under a label (`wait`). */
export interface Step {
  type: StepType;
  id: string;
  action: StepAction;
}

/** Something the recording machine must have before the demo can run. */
export interface Requirement {
  /** A shell command that exits 0 when the requirement is met. */
  check: string;
  /** What to tell the person when it is not, e.g. how to start or install it. */
  hint: string;
}

export interface DemoDefinition {
  /** File-safe name: used for out/<name>/, the script demos/<name>.md and the video file name. */
  name: string;
  /** Checked before anything else, so a missing tool fails in a second and not after a long timeout. Defaults to none. */
  requires?: Requirement[];
  /** Shell commands run before the app starts, to reset containers, images or sandboxes. Defaults to none. */
  setup?: string[];
  steps: Step[];
  /** Runs in the app after the last step, off camera, e.g. to remove what the demo created. Defaults to none. */
  cleanup?: StepAction;
}

export function show(id: string, action: StepAction): Step {
  return { type: 'show', id, action };
}

export function wait(id: string, action: StepAction): Step {
  return { type: 'wait', id, action };
}

export function defineDemo(definition: DemoDefinition): DemoDefinition {
  const ids = new Set<string>();
  for (const step of definition.steps) {
    if (ids.has(step.id)) {
      throw new Error(`Demo ${definition.name}: step id "${step.id}" is used twice`);
    }
    ids.add(step.id);
  }
  if (!/^[a-z0-9][a-z0-9-]*$/.test(definition.name)) {
    throw new Error(`Demo name "${definition.name}" must be lowercase letters, digits and dashes`);
  }
  return definition;
}
