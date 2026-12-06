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

// File layout, the files each stage hands to the next, and small process helpers.
//
// The studio knows nothing about the application being recorded: it reads a recording
// (raw.webm + record.json) and a script (<name>.md) and turns them into a video. Every path
// written into a file is relative, so a folder produced in the container can be read on the
// host and the other way round.

import { spawn } from 'node:child_process';
import { existsSync } from 'node:fs';
import { open, readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import { loadScript, mergeScript, type ScriptedStep, type StepType } from './script.ts';

const STUDIO_ROOT = resolve(dirname(fileURLToPath(import.meta.url)), '..');
/** In a checkout the studio sits in tests/demos/studio, next to demos/, out/ and .cache/. */
const WORK_ROOT = resolve(STUDIO_ROOT, '..');

/** Scripts (<name>.md) and approved QA frames (<name>.approved.json). */
export const DEMOS_DIR = resolve(process.env.DEMO_DEMOS_DIR ?? join(WORK_ROOT, 'demos'));
/** One folder per demo: the recording goes in, the video comes out. */
export const OUT_ROOT = resolve(process.env.DEMO_OUT_DIR ?? join(WORK_ROOT, 'out'));
/** Narration clips, kept between runs. */
export const CACHE_DIR = resolve(process.env.DEMO_CACHE_DIR ?? join(WORK_ROOT, '.cache'));
/** Optional respellings for the voice. */
export const PRONUNCIATIONS_FILE = resolve(process.env.DEMO_PRONUNCIATIONS ?? join(WORK_ROOT, 'pronunciations.json'));

/** Output frame size. The window is recorded at this size divided by the scale factor. */
export const VIDEO = { width: 1920, height: 1080, fps: 30 } as const;
/** Window size in CSS pixels: large, readable UI in a 1080p frame. */
export const WINDOW = { width: 1280, height: 720 } as const;

/** Application start-up becomes a wait step with this id, so the planner compresses it. */
export const STARTUP_STEP_ID = 'startup';

export function outDir(name: string): string {
  return join(OUT_ROOT, name);
}

/** A position in the window, as fractions of its width and height. */
export interface Point {
  x: number;
  y: number;
}

/** One step as it happened. */
export interface RecordedStep {
  id: string;
  type: StepType;
  start: number;
  end: number;
  /** When the step's `|` lands: the cursor arriving for its first click, or ctx.cue(). Missing when the step did neither. */
  cue?: number;
  /** When the step's first click was sent. */
  click?: number;
  /** Where the cursor was at the cue, and when the step ended: subtitles keep clear of it. */
  cursorAtCue?: Point;
  cursorAtEnd?: Point;
}

/** Written by the recorder next to raw.webm. Times are clock milliseconds. */
export interface RecordFile {
  demo: string;
  /** The application's name, for the start-up label and the end card. */
  product: string;
  appVersion: string;
  video: string;
  recordedAt: string;
  passed: boolean;
  error?: string;
  /** A fast run without video, to check the actions. Never built into a video. */
  rehearsal?: boolean;
  /** When the application was ready for the first step. */
  readyAt: number;
  /** When each sync marker was first painted: after start-up and after the last step. */
  markers: number[];
  steps: RecordedStep[];
}

/** Written by the sync stage: the recording's steps in seconds into raw.webm, start-up first. */
export interface EventsFile {
  demo: string;
  product: string;
  appVersion: string;
  video: string;
  recordedAt: string;
  events: RecordedStep[];
}

/** A demo as the studio sees it: the recorded steps with the words from <name>.md. */
export interface Demo {
  name: string;
  title: string;
  /** Wanted length, when the script sets one. */
  targetSeconds?: number;
  voice: string;
  steps: ScriptedStep[];
}

/** One spoken clip. `file` is relative to the cache folder; a silent demo (voice: none) has none. */
export interface VoicePart {
  text: string;
  file?: string;
  duration: number;
}

/** Written by the voice stage: per narrated step, the words before its cue and after it. */
export interface VoiceFile {
  voice: string;
  clips: Array<{ id: string; text: string; before?: VoicePart; after?: VoicePart }>;
}

export type SubtitlePosition = 'top' | 'bottom';

/** A clip placed on the edited timeline. */
export interface NarrationPart extends VoicePart {
  start: number;
  /** Where its subtitle goes: the top when the cursor works in the bottom of the window. */
  position: SubtitlePosition;
}

/** One piece of the edited video, in order. */
export interface EdlSegment {
  id: string;
  kind: 'show' | 'wait' | 'endcard';
  /** Source span in raw.webm. Unused for the end card. */
  srcIn: number;
  srcOut: number;
  speed: number;
  /** Seconds to freeze the first frame before the span plays. */
  preHold: number;
  /** Seconds to freeze the last frame after the span plays. */
  hold: number;
  /** Where the segment starts in the finished video, and how long it lasts there. */
  outStart: number;
  outDuration: number;
  label?: string;
  /** The step's line, as one or two clips (before and after its cue). On the step's first segment. */
  narration?: { text: string; parts: NarrationPart[] };
  /** Where the step's cue lands in the finished video. */
  cueAt?: number;
  /** Where the screen visibly changes after the click, if it does; the words after the cue start a pause later. */
  changeAt?: number;
}

/** Written by the plan stage. */
export interface EdlFile {
  demo: string;
  title: string;
  product: string;
  appVersion: string;
  targetSeconds?: number;
  totalSeconds: number;
  segments: EdlSegment[];
}

export interface SubtitleCue {
  start: number;
  end: number;
  lines: string[];
  position: SubtitlePosition;
}

export async function readJson<T>(path: string): Promise<T> {
  return JSON.parse(await readFile(path, 'utf-8')) as T;
}

export async function writeJson(path: string, value: unknown): Promise<void> {
  await writeFile(path, `${JSON.stringify(value, undefined, 2)}\n`);
}

/** Demos that have a script, by name. */
export async function listScriptNames(): Promise<string[]> {
  const files = existsSync(DEMOS_DIR) ? await readdir(DEMOS_DIR) : [];
  return files
    .filter(file => file.endsWith('.md'))
    .map(file => file.replace(/\.md$/, ''))
    .toSorted((a, b) => a.localeCompare(b));
}

/** The last recording of a demo that passed. */
export async function loadRecord(name: string): Promise<RecordFile> {
  const file = join(outDir(name), 'record.json');
  if (!existsSync(file)) {
    throw new Error(`${name} has no recording in ${outDir(name)}; record it first`);
  }
  return readJson<RecordFile>(file);
}

/** The last recording attempt, when it failed: its files sit in out/<name>/failed until an attempt passes. */
export async function loadFailedAttempt(name: string): Promise<RecordFile | undefined> {
  const file = join(outDir(name), 'failed', 'record.json');
  return existsSync(file) ? readJson<RecordFile>(file) : undefined;
}

/** The recorded steps paired with the script's words. The script may change after recording; its steps may not. */
export async function loadDemo(name: string): Promise<Demo> {
  const record = await loadRecord(name);
  const source = `${name}.md`;
  const script = await loadScript(join(DEMOS_DIR, source), source);
  return {
    name,
    title: script.title,
    targetSeconds: script.targetSeconds,
    voice: script.voice,
    steps: mergeScript(record.steps, script, source, 'the recording'),
  };
}

export interface RunResult {
  code: number;
  stdout: string;
  stderr: string;
  /** stdout as bytes, for programs that write binary data. */
  raw: Buffer;
}

export interface RunOptions {
  cwd?: string;
  env?: NodeJS.ProcessEnv;
  /** Show the program's output as it runs. */
  inherit?: boolean;
  /** Write the program's output to this file instead of collecting it. */
  logFile?: string;
  allowFailure?: boolean;
}

/** Run a program without a shell and collect its output. Rejects when it exits non-zero, unless allowFailure. */
export async function run(command: string, args: string[], options: RunOptions = {}): Promise<RunResult> {
  const log = options.logFile ? await open(options.logFile, 'w') : undefined;
  try {
    return await new Promise<RunResult>((resolvePromise, reject) => {
      const child = spawn(command, args, {
        cwd: options.cwd,
        env: options.env ?? process.env,
        stdio: log ? ['ignore', log.fd, log.fd] : options.inherit ? 'inherit' : ['ignore', 'pipe', 'pipe'],
      });
      const out: Buffer[] = [];
      let stderr = '';
      child.stdout?.on('data', (data: Buffer) => out.push(data));
      child.stderr?.on('data', (data: Buffer) => (stderr += data.toString()));
      child.on('error', error => reject(new Error(`Could not start ${command}: ${error.message}`)));
      child.on('close', code => {
        const raw = Buffer.concat(out);
        const result = { code: code ?? 1, stdout: raw.toString(), stderr, raw };
        if (result.code !== 0 && !options.allowFailure) {
          reject(new Error(`${command} exited with ${result.code}\n${stderr.slice(-4000)}`));
        } else {
          resolvePromise(result);
        }
      });
    });
  } finally {
    await log?.close();
  }
}

/** Duration of a media file in seconds, decoding it when the container has no duration (Playwright's webm). */
export async function probeDuration(path: string): Promise<number> {
  const { stdout } = await run('ffprobe', [
    '-v',
    'error',
    '-show_entries',
    'format=duration',
    '-of',
    'default=noprint_wrappers=1:nokey=1',
    path,
  ]);
  const value = Number.parseFloat(stdout.trim());
  if (Number.isFinite(value) && value > 0) {
    return value;
  }
  // No duration in the header: decode to the end and read the last timestamp.
  const decoded = await run('ffmpeg', ['-hide_banner', '-nostats', '-i', path, '-f', 'null', '-'], {
    allowFailure: true,
  });
  const matches = [...decoded.stderr.matchAll(/time=(\d+):(\d+):(\d+(?:\.\d+)?)/g)];
  const last = matches.at(-1);
  if (!last) {
    throw new Error(`Could not read the duration of ${path}`);
  }
  return Number(last[1]) * 3600 + Number(last[2]) * 60 + Number(last[3]);
}
