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

// The studio: turns recordings into videos. `node src/cli.ts <stage> [demo...]`.
// Each stage reads the previous stage's files in out/<demo>/, so any stage can be rerun alone.
// It runs the same in its container image and on a machine with ffmpeg and `npm ci` done here.

import { existsSync } from 'node:fs';
import { join } from 'node:path';

import { approveDemo, checkDemo } from './check.ts';
import { planDemo } from './plan.ts';
import { listScriptNames, loadDemo, loadFailedAttempt, OUT_ROOT, outDir, writeJson } from './project.ts';
import { renderDemo } from './render.ts';
import { subsDemo } from './subs.ts';
import { syncDemo } from './sync.ts';
import { voiceDemo } from './voice.ts';

const USAGE = `Usage: node src/cli.ts <command> [demo...] [--no-burn]

  sync     Map the recording's step times onto raw.webm (events.json)
  voice    Narrate each line with Kokoro (cached), or time it when the script says "voice: none"
  plan     Build the edit: compress waits, trim freezes, place each line around its click
  subs     Write subtitles from the narration on the edited timeline
  render   Encode <demo>-v<version>.mp4, .srt and thumb.png
  check    Plain checks, and two QA frames per narration line
  build    All of the above for each demo; writes report.json
  approve  Mark a demo's current QA frames as reviewed
  list     List the demos that have a script

With no demo names, a command runs on every demo that has a script.
Folders: DEMO_DEMOS_DIR (scripts), DEMO_OUT_DIR (recordings and videos), DEMO_CACHE_DIR (narration clips).`;

export interface ReportRow {
  demo: string;
  status: 'passed' | 'checks failed' | 'record failed' | 'not recorded' | 'build failed';
  detail: string;
  /** Checks that did not pass but do not fail the build. */
  warnings: string[];
  /** Relative to the output folder. */
  video?: string;
}

async function buildDemo(name: string, burnSubtitles: boolean): Promise<ReportRow> {
  const failed = await loadFailedAttempt(name);
  if (failed) {
    return {
      demo: name,
      status: 'record failed',
      detail: `${failed.error ?? 'unknown error'} (see ${join(name, 'failed')})`,
      warnings: [],
    };
  }
  if (!existsSync(join(outDir(name), 'record.json'))) {
    return { demo: name, status: 'not recorded', detail: 'record it first', warnings: [] };
  }
  try {
    await syncDemo(name);
    const demo = await loadDemo(name);
    await voiceDemo(demo);
    await planDemo(demo);
    await subsDemo(name);
    await renderDemo(name, { burnSubtitles });
    const qa = await checkDemo(name);
    const describe = (severity: 'error' | 'warning'): string[] =>
      qa.checks
        .filter(check => !check.passed && check.severity === severity)
        .map(check => `${check.name}: ${check.detail}`);
    return {
      demo: name,
      status: qa.passed ? 'passed' : 'checks failed',
      detail: describe('error').join('; '),
      warnings: describe('warning'),
      video: join(name, qa.video),
    };
  } catch (error: unknown) {
    console.error(`[${name}] build failed:`, error);
    return {
      demo: name,
      status: 'build failed',
      detail: error instanceof Error ? error.message : String(error),
      warnings: [],
    };
  }
}

async function build(names: string[], burnSubtitles: boolean): Promise<boolean> {
  const rows: ReportRow[] = [];
  for (const name of names) {
    rows.push(await buildDemo(name, burnSubtitles));
  }
  await writeJson(join(OUT_ROOT, 'report.json'), { demos: rows });
  console.log('\nDemo report');
  for (const row of rows) {
    const detail = row.detail ? ` — ${row.detail}` : '';
    console.log(`  ${row.status === 'passed' ? 'PASS' : 'FAIL'}  ${row.demo.padEnd(28)} ${row.status}${detail}`);
    for (const warning of row.warnings) {
      console.log(`        warning: ${warning}`);
    }
  }
  return rows.every(row => row.status === 'passed');
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  const burnSubtitles = !rest.includes('--no-burn');
  const requested = rest.filter(arg => !arg.startsWith('--'));
  const known = await listScriptNames();
  const unknown = requested.filter(name => !known.includes(name));
  if (unknown.length) {
    console.error(`Unknown demo(s): ${unknown.join(', ')}. Known: ${known.join(', ')}`);
    return 2;
  }
  const names = requested.length ? requested : known;

  switch (command) {
    case 'list':
      console.log(known.join('\n'));
      return 0;
    case 'sync':
      for (const name of names) await syncDemo(name);
      return 0;
    case 'voice':
      for (const name of names) await voiceDemo(await loadDemo(name));
      return 0;
    case 'plan':
      for (const name of names) await planDemo(await loadDemo(name));
      return 0;
    case 'subs':
      for (const name of names) await subsDemo(name);
      return 0;
    case 'render':
      for (const name of names) await renderDemo(name, { burnSubtitles });
      return 0;
    case 'check': {
      let ok = true;
      for (const name of names) ok = (await checkDemo(name)).passed && ok;
      return ok ? 0 : 1;
    }
    case 'approve':
      for (const name of names) await approveDemo(name);
      return 0;
    case 'build':
      return (await build(names, burnSubtitles)) ? 0 : 1;
    default:
      console.log(USAGE);
      return command ? 2 : 0;
  }
}

try {
  process.exitCode = await main();
} catch (error: unknown) {
  console.error(error instanceof Error ? error.message : error);
  process.exitCode = 1;
}
