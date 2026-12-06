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

// The narration script: the words, on-screen labels, title, length and voice of a demo,
// written by a person in demos/<name>.md. The demo's .ts file holds only the actions.
//
//   ---
//   title: Add a skill to Kaiden
//   target: 30
//   ---
//   ## Script
//   ### open-settings
//   Skills teach your agents how your team works. You will find them in Settings. |
//   ### provision
//   Label: Starting the sandbox
//
// Everything under a step heading is spoken, up to the next step or "##" heading; notes go in
// <!-- -->. A `|` marks where the step's action lands in the line: words before it play first,
// then the action, then the words after it. A line without one starts as the action happens.

import { readFile } from 'node:fs/promises';

export const CUE_MARK = '|';
export const DEFAULT_VOICE = 'af_heart';
/** `voice: none` makes a silent video: subtitles only, timed as if the lines were spoken. */
export const NO_VOICE = 'none';

export type StepType = 'show' | 'wait';

export interface ScriptStep {
  id: string;
  /** Narration as written, `|` included. Undefined when the step is silent. */
  say?: string;
  /** On-screen label for a wait step. */
  label?: string;
}

/** A step of the script paired with its action's type. */
export interface ScriptedStep extends ScriptStep {
  type: StepType;
}

export interface DemoScript {
  title: string;
  /** Wanted length in seconds. Undefined when the script leaves it open: the video is as long as its lines. */
  targetSeconds?: number;
  voice: string;
  steps: ScriptStep[];
}

const STEP_ID = /^[a-z0-9][a-z0-9-]*$/;
const LABEL_PREFIX = 'label:';
const SETTINGS = ['title', 'target', 'voice'] as const;
type Setting = (typeof SETTINGS)[number];

function isSetting(key: string): key is Setting {
  return (SETTINGS as readonly string[]).includes(key);
}

function parseSettings(text: string, source: string): { settings: Partial<Record<Setting, string>>; body: string } {
  const match = /^---\r?\n([\s\S]*?)\r?\n---\r?\n/.exec(text);
  if (!match) {
    throw new Error(`${source}: start with a settings block: ---, then "title: ...", then ---`);
  }
  const settings: Partial<Record<Setting, string>> = {};
  for (const line of match[1].split(/\r?\n/)) {
    if (!line.trim()) {
      continue;
    }
    const separator = line.indexOf(':');
    const key = line.slice(0, Math.max(0, separator)).trim().toLowerCase();
    if (separator < 0 || !isSetting(key)) {
      throw new Error(`${source}: unknown setting "${line.trim()}"; use ${SETTINGS.join(', ')}`);
    }
    settings[key] = line.slice(separator + 1).trim();
  }
  return { settings, body: text.slice(match[0].length) };
}

/** The lines of the "## Script" section, without HTML comments. */
function scriptSection(body: string, source: string): string[] {
  const lines = body.replace(/<!--[\s\S]*?-->/g, '').split(/\r?\n/);
  const start = lines.findIndex(line => /^##\s+script\s*$/i.test(line.trim()));
  if (start < 0) {
    throw new Error(`${source}: no "## Script" section`);
  }
  const rest = lines.slice(start + 1);
  const end = rest.findIndex(line => /^##\s/.test(line));
  return end < 0 ? rest : rest.slice(0, end);
}

export function parseScript(text: string, source: string): DemoScript {
  const { settings, body } = parseSettings(text, source);
  if (!settings.title) {
    throw new Error(`${source}: the settings block needs a title`);
  }
  const targetSeconds = settings.target ? Number(settings.target) : undefined;
  if (targetSeconds !== undefined && (!Number.isFinite(targetSeconds) || targetSeconds <= 0)) {
    throw new Error(`${source}: target must be a number of seconds, not "${settings.target}"`);
  }

  const steps: Array<ScriptStep & { words: string[] }> = [];
  for (const raw of scriptSection(body, source)) {
    const line = raw.trim();
    if (!line) {
      continue;
    }
    if (/^###\s/.test(line)) {
      const id = line.slice(3).trim();
      if (!STEP_ID.test(id)) {
        throw new Error(`${source}: step "${id}" must be lowercase letters, digits and dashes`);
      }
      if (steps.some(step => step.id === id)) {
        throw new Error(`${source}: step "${id}" appears twice`);
      }
      steps.push({ id, words: [] });
      continue;
    }
    const step = steps.at(-1);
    if (!step) {
      throw new Error(`${source}: "${line}" comes before the first step; start each step with "### step-id"`);
    }
    if (/^([-*+>]\s|\d+[.)]\s|\||```|#)/.test(line)) {
      throw new Error(
        `${source}: step "${step.id}" has "${line}", which is not narration; everything under a step is spoken, so put notes in <!-- -->`,
      );
    }
    if (line.toLowerCase().startsWith(LABEL_PREFIX)) {
      step.label = line.slice(LABEL_PREFIX.length).trim();
    } else {
      step.words.push(line);
    }
  }

  return {
    title: settings.title,
    targetSeconds,
    voice: settings.voice ?? DEFAULT_VOICE,
    steps: steps.map(({ words, ...step }) => {
      const say = words.join(' ').replace(/\s+/g, ' ').trim();
      if (say.split(CUE_MARK).length > 2) {
        throw new Error(`${source}: step "${step.id}" has more than one ${CUE_MARK}`);
      }
      return say ? { ...step, say } : step;
    }),
  };
}

/**
 * Pair each action with its words. The script and the actions must list the same steps in the
 * same order. `actionsName` says where the actions come from, for the messages: the demo's
 * .demo.ts file before recording, the recording after it.
 */
export function mergeScript(
  actions: ReadonlyArray<{ id: string; type: StepType }>,
  script: DemoScript,
  source: string,
  actionsName: string,
): ScriptedStep[] {
  const actionIds = actions.map(step => step.id);
  const scriptIds = script.steps.map(step => step.id);
  if (actionIds.join() !== scriptIds.join()) {
    const missing = actionIds.filter(id => !scriptIds.includes(id));
    const extra = scriptIds.filter(id => !actionIds.includes(id));
    const problems = [
      missing.length ? `missing from the script: ${missing.join(', ')}` : '',
      extra.length ? `in the script but not in ${actionsName}: ${extra.join(', ')}` : '',
      !missing.length && !extra.length ? `order differs; ${actionsName} runs ${actionIds.join(', ')}` : '',
    ].filter(Boolean);
    throw new Error(`${source}: the steps do not match ${actionsName} (${problems.join('; ')})`);
  }
  return actions.map((step, index): ScriptedStep => {
    const words = script.steps[index];
    if (step.type === 'wait' && !words.label) {
      throw new Error(`${source}: wait step "${step.id}" needs a "Label: ..." line, shown while it is sped up`);
    }
    if (step.type === 'show' && words.label) {
      throw new Error(`${source}: "${step.id}" plays at normal speed and shows no label; remove its Label line`);
    }
    if (step.type === 'wait' && words.say?.includes(CUE_MARK)) {
      throw new Error(`${source}: wait step "${step.id}" is sped up, so its line cannot have a ${CUE_MARK}`);
    }
    return { id: step.id, type: step.type, say: words.say, label: words.label };
  });
}

/** Split a line at its `|`. A line without one is all "after": it starts as the action happens. */
export function splitAtCue(say: string): { before: string; after: string } {
  const index = say.indexOf(CUE_MARK);
  if (index < 0) {
    return { before: '', after: say.trim() };
  }
  return { before: say.slice(0, index).trim(), after: say.slice(index + 1).trim() };
}

/** The line as viewers read it in the subtitles. */
export function displayText(say: string): string {
  const { before, after } = splitAtCue(say);
  return [before, after].filter(Boolean).join(' ');
}

export async function loadScript(file: string, source: string): Promise<DemoScript> {
  return parseScript(await readFile(file, 'utf-8'), source);
}
