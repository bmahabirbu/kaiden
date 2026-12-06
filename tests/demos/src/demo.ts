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

// Where things are in a checkout, and loading a demo's actions for the recorder.

import { existsSync } from 'node:fs';
import { readdir } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

import { DEMOS_DIR, outDir, readJson, type RecordFile } from '../studio/src/project.ts';
import { loadScript, mergeScript } from '../studio/src/script.ts';
import type { DemoDefinition } from './define.ts';

export const DEMOS_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
export const REPO_ROOT = resolve(DEMOS_ROOT, '../..');
export const STUDIO_ROOT = join(DEMOS_ROOT, 'studio');

/** Where the last attempt at a demo left its record.json, by what kind of attempt it was. */
export const ATTEMPT_FOLDERS = { failed: 'failed', rehearsal: 'rehearsal' } as const;

export async function listDemoNames(): Promise<string[]> {
  const files = await readdir(DEMOS_DIR);
  return files
    .filter(file => file.endsWith('.demo.ts'))
    .map(file => file.replace(/\.demo\.ts$/, ''))
    .toSorted((a, b) => a.localeCompare(b));
}

/** A demo's actions, checked against its script so a mismatch stops before the app is launched. */
export async function loadDemoActions(name: string): Promise<DemoDefinition> {
  const module = (await import(pathToFileURL(join(DEMOS_DIR, `${name}.demo.ts`)).href)) as {
    default?: DemoDefinition;
  };
  const definition = module.default;
  if (!definition) {
    throw new Error(`demos/${name}.demo.ts has no default export; export defineDemo({...}) as default`);
  }
  if (definition.name !== name) {
    throw new Error(`demos/${name}.demo.ts declares name "${definition.name}"; it must match the file name`);
  }
  const source = `demos/${name}.md`;
  mergeScript(definition.steps, await loadScript(join(DEMOS_DIR, `${name}.md`), source), source, `${name}.demo.ts`);
  return definition;
}

/** The record.json of a demo's last attempt of that kind, if it left one. */
export async function readAttempt(name: string, folder?: string): Promise<RecordFile | undefined> {
  const file = join(outDir(name), folder ?? '', 'record.json');
  return existsSync(file) ? readJson<RecordFile>(file) : undefined;
}
