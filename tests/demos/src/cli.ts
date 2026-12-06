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

// Entry point: `node src/cli.ts <command> [demo...]` (`pnpm demo ...` from the repository root).
// Recording runs here, against the application, and needs only Playwright. Everything after it
// is the studio's work and runs in its container (studio/), or on this machine with --local.

import { mkdir } from 'node:fs/promises';
import { createRequire } from 'node:module';
import { join } from 'node:path';

import { OUT_ROOT, run } from '../studio/src/project.ts';
import { ATTEMPT_FOLDERS, DEMOS_ROOT, listDemoNames, readAttempt, REPO_ROOT } from './demo.ts';
import { buildStudioImage, runStudio } from './studio.ts';

const STUDIO_COMMANDS = ['sync', 'voice', 'plan', 'subs', 'render', 'check', 'build', 'approve'];

const USAGE = `Usage: pnpm demo <command> [demo...] [--local] [--verbose] [--no-burn]

  record        Run the demo against the application and record raw.webm + record.json
  rehearse      Run the demo's steps as fast as they go, without video, to check the actions
  build         Turn the recordings into videos: sync, voice, plan, subs, render, check
  all           record, then build; pass/fail report in out/report.json
  check         Run the checks again and extract the QA frames
  approve       Mark a demo's current QA frames as reviewed
  list          List demos
  studio-image  Build the studio's container image from studio/

  sync, voice, plan, subs and render run one stage of build.

With no demo names, a command runs on every demo in demos/.
  --local    run the studio on this machine (ffmpeg, and "npm ci" in studio/) instead of in its container
  --verbose  show the application's and Playwright's output while recording (it goes to out/record.log otherwise)
  --no-burn  leave the subtitles out of the picture; the .srt is still written`;

interface Flags {
  local: boolean;
  verbose: boolean;
  passThrough: string[];
}

/** Record or rehearse the demos. Returns the names that passed. */
async function record(names: string[], rehearse: boolean, flags: Flags): Promise<string[]> {
  await mkdir(OUT_ROOT, { recursive: true });
  // Playwright as this package resolves it: in the monorepo that is the copy the e2e page objects
  // use, so only one is ever loaded; copied elsewhere, it is the copy installed next to it.
  const fromHere = createRequire(join(DEMOS_ROOT, 'package.json'));
  const playwright = [
    process.execPath,
    fromHere.resolve('@playwright/test/cli'),
    'test',
    '-c',
    join(DEMOS_ROOT, 'playwright.config.ts'),
  ];
  // Linux machines without a screen get a virtual one, sized for the 1080p frame.
  const xvfb = join(REPO_ROOT, 'node_modules', '.bin', 'xvfb-maybe');
  const [command, ...args] =
    process.platform === 'linux' && !process.env.DISPLAY
      ? [xvfb, '--auto-servernum', '--server-args=-screen 0 1920x1080x24', '--', ...playwright]
      : playwright;
  // The application logs a lot while it runs: keep it in a file unless asked for.
  const logFile = join(OUT_ROOT, 'record.log');
  const startedAt = Date.now();
  await run(command, args, {
    ...(flags.verbose ? { inherit: true } : { logFile }),
    allowFailure: true,
    env: { ...process.env, DEMOS: names.join(','), ...(rehearse ? { DEMO_REHEARSE: '1' } : {}) },
  });

  const passed: string[] = [];
  const verb = rehearse ? 'rehearsed' : 'recorded';
  for (const name of names) {
    const failed = await readAttempt(name, rehearse ? ATTEMPT_FOLDERS.rehearsal : ATTEMPT_FOLDERS.failed);
    const latest = rehearse ? failed : (failed ?? (await readAttempt(name)));
    // A record.json older than this run is a previous attempt: this one wrote nothing.
    const attempt = latest && Date.parse(latest.recordedAt) >= startedAt ? latest : undefined;
    if (attempt?.passed) {
      passed.push(name);
      console.log(`PASS  ${name}: ${verb} ${attempt.steps.length} steps`);
    } else if (attempt) {
      const folder = join('out', name, rehearse ? ATTEMPT_FOLDERS.rehearsal : ATTEMPT_FOLDERS.failed);
      console.log(`FAIL  ${name}: ${attempt.error ?? 'unknown error'}`);
      console.log(`      the page when it failed: ${folder}/failure.aria.yml (text), ${folder}/failure.png`);
    } else {
      console.log(`FAIL  ${name}: the recorder wrote nothing`);
    }
  }
  if (passed.length < names.length && !flags.verbose) {
    console.log(`      full output: ${logFile}`);
  }
  return passed;
}

async function main(): Promise<number> {
  const [command, ...rest] = process.argv.slice(2);
  const flags: Flags = {
    local: rest.includes('--local') || process.env.DEMO_STUDIO === 'local',
    verbose: rest.includes('--verbose'),
    passThrough: rest.filter(arg => arg === '--no-burn'),
  };
  const requested = rest.filter(arg => !arg.startsWith('--'));
  const known = await listDemoNames();
  const unknown = requested.filter(name => !known.includes(name));
  if (unknown.length) {
    console.error(`Unknown demo(s): ${unknown.join(', ')}. Known: ${known.join(', ')}`);
    return 2;
  }
  const names = requested.length ? requested : known;
  const studio = (stage: string): Promise<number> =>
    runStudio([stage, ...names, ...flags.passThrough], { local: flags.local });

  switch (command) {
    case 'list':
      console.log(known.join('\n'));
      return 0;
    case 'record':
    case 'rehearse': {
      const passed = await record(names, command === 'rehearse', flags);
      return passed.length === names.length ? 0 : 1;
    }
    case 'all': {
      const passed = await record(names, false, flags);
      // Demos that failed to record are in the report too: the studio sees their failed attempt.
      const code = await studio('build');
      return passed.length === names.length ? code : 1;
    }
    case 'studio-image':
      await buildStudioImage();
      return 0;
    default:
      if (command && STUDIO_COMMANDS.includes(command)) {
        return studio(command);
      }
      console.log(USAGE);
      return command ? 2 : 0;
  }
}

process.exitCode = await main();
