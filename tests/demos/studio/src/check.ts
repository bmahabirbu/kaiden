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

// Stage 6, check. Plain checks run here with no AI. Errors mean the video is broken
// (overlapping narration, no sound); warnings are for a person to weigh (length against the
// target, long silences, long still frames) and never fail a build.
//
// It also extracts two small frames per narration line into qa/, one just after the line
// starts and one as it ends, for a reviewer to compare with what is being said. Each frame is
// compared with the one approved for the demo (demos/<name>.approved.json): only frames marked
// `changed` need looking at again.

import { existsSync } from 'node:fs';
import { mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { DEMOS_DIR, type EdlFile, outDir, probeDuration, readJson, run, writeJson } from './project.ts';
import { videoBaseName } from './render.ts';
import { findSyncMarkers, type MarkerSpan } from './sync.ts';

export const MAX_SILENCE_SECONDS = 3;
/** A frame frozen for longer than this while a line plays is worth a second look. */
export const MAX_STILL_SECONDS = 6;
export const LENGTH_TOLERANCE = 0.1;
/** Narration quieter than this on average means the sound did not make it into the video. */
const MIN_MEAN_VOLUME_DB = -45;
/** The "start" QA frame is taken this long into a line: past the first word, before the screen moves on. */
const QA_START_OFFSET = 0.8;
/** QA frames are for reading a screen, not for pixel work: half size keeps them cheap to look at. */
export const QA_FRAME_WIDTH = 960;
/** A frame's fingerprint: its picture shrunk to this many grey cells. */
const FINGERPRINT = { width: 16, height: 9 } as const;
/**
 * Two fingerprints differ when a few cells changed a lot (a dialog, a toast, another panel) or
 * the whole picture drifted (another page). Smaller differences are the noise between two
 * recordings of the same screen: a caret, a clock, a cursor a few pixels off, a field caught a
 * few characters further into being typed (measured: a mean of 3.5 and no cell over 27, against
 * 67 and more in at least two cells for the smallest real change).
 */
export const FRAME_CHANGE = { cell: 40, cells: 2, mean: 6 } as const;

export interface CheckResult {
  name: string;
  passed: boolean;
  severity: 'error' | 'warning';
  detail: string;
}

export interface QaFrame {
  id: string;
  say: string;
  at: 'start' | 'end';
  time: number;
  /** Relative to the demo's output folder. */
  file: string;
  /** False when the frame matches the approved one: no need to look at it again. */
  changed: boolean;
}

export interface QaFile {
  demo: string;
  /** Relative to the demo's output folder. */
  video: string;
  /** True when no check of severity "error" failed. */
  passed: boolean;
  checks: CheckResult[];
  /** Whether the demo has approved frames to compare with. */
  approved: boolean;
  frames: QaFrame[];
}

/** demos/<name>.approved.json and out/<name>/qa/fingerprints.json: frame key to fingerprint, base64. */
export interface FingerprintFile {
  demo: string;
  frames: Record<string, string>;
}

function frameKey(frame: Pick<QaFrame, 'id' | 'at'>): string {
  return `${frame.id}/${frame.at}`;
}

function approvedFile(name: string): string {
  return join(DEMOS_DIR, `${name}.approved.json`);
}

export function plainChecks(
  edl: EdlFile,
  actualSeconds: number,
  meanVolumeDb?: number,
  markers: MarkerSpan[] = [],
): CheckResult[] {
  const checks: CheckResult[] = [];
  // The recorder's sync marker is for the studio only: a cut that lets it through is a bug.
  const shown = markers.map(span => `${span.start.toFixed(1)}–${span.end.toFixed(1)}s`).join(', ');
  checks.push({
    name: 'no sync marker in the video',
    severity: 'error',
    passed: markers.length === 0,
    detail: markers.length ? `the magenta sync square shows at ${shown}` : 'ok',
  });
  if (edl.targetSeconds !== undefined) {
    const low = edl.targetSeconds * (1 - LENGTH_TOLERANCE);
    const high = edl.targetSeconds * (1 + LENGTH_TOLERANCE);
    checks.push({
      name: 'length',
      severity: 'warning',
      passed: actualSeconds >= low && actualSeconds <= high,
      detail: `${actualSeconds.toFixed(1)}s, target ${edl.targetSeconds}s (${low.toFixed(1)}–${high.toFixed(1)}s)`,
    });
  }

  const lines = edl.segments
    .flatMap(segment => (segment.narration?.parts ?? []).map(part => ({ id: segment.id, ...part })))
    .toSorted((a, b) => a.start - b.start);
  const overlaps = lines.slice(1).filter((line, i) => line.start < lines[i].start + lines[i].duration - 0.01);
  checks.push({
    name: 'no overlapping narration',
    severity: 'error',
    passed: overlaps.length === 0,
    detail: overlaps.length ? `overlaps at: ${overlaps.map(line => line.id).join(', ')}` : 'ok',
  });

  // Silence before the first line and between lines; the end card is allowed to be quiet.
  const gaps: string[] = [];
  let previousEnd = 0;
  for (const line of lines) {
    if (line.start - previousEnd > MAX_SILENCE_SECONDS) {
      gaps.push(`${previousEnd.toFixed(1)}–${line.start.toFixed(1)}s before "${line.id}"`);
    }
    previousEnd = line.start + line.duration;
  }
  checks.push({
    name: `no silence over ${MAX_SILENCE_SECONDS}s`,
    severity: 'warning',
    passed: gaps.length === 0,
    detail: gaps.length ? gaps.join('; ') : 'ok',
  });

  // A frame held while a line plays: nothing moves on screen, so give the step something to show or shorten its line.
  const stills = edl.segments
    .filter(segment => segment.kind === 'show' && segment.preHold + segment.hold > MAX_STILL_SECONDS)
    .map(segment => `"${segment.id}" holds a still frame for ${(segment.preHold + segment.hold).toFixed(1)}s`);
  checks.push({
    name: `no still frame over ${MAX_STILL_SECONDS}s`,
    severity: 'warning',
    passed: stills.length === 0,
    detail: stills.length ? stills.join('; ') : 'ok',
  });

  if (lines.some(line => line.file)) {
    checks.push({
      name: 'narration is audible',
      severity: 'error',
      passed: meanVolumeDb !== undefined && meanVolumeDb > MIN_MEAN_VOLUME_DB,
      detail: meanVolumeDb === undefined ? 'no audio level could be read' : `mean volume ${meanVolumeDb.toFixed(1)} dB`,
    });
  }
  return checks;
}

/** Whether a frame differs from the approved one by more than the noise between two recordings. */
export function frameChanged(approved: Uint8Array | undefined, current: Uint8Array): boolean {
  if (approved?.length !== current.length) {
    return true;
  }
  let total = 0;
  let cells = 0;
  current.forEach((value, index) => {
    const difference = Math.abs(value - approved[index]);
    total += difference;
    if (difference > FRAME_CHANGE.cell) {
      cells++;
    }
  });
  return cells >= FRAME_CHANGE.cells || total / current.length > FRAME_CHANGE.mean;
}

async function meanVolume(video: string): Promise<number | undefined> {
  const { stderr } = await run('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    video,
    '-vn',
    '-af',
    'volumedetect',
    '-f',
    'null',
    '-',
  ]);
  const match = /mean_volume: (-?[\d.]+) dB/.exec(stderr);
  return match ? Number(match[1]) : undefined;
}

/** Save one small frame of the video and return its fingerprint. */
async function extractFrame(video: string, time: number, file: string): Promise<Buffer> {
  const { raw } = await run('ffmpeg', [
    '-hide_banner',
    '-y',
    '-ss',
    time.toFixed(3),
    '-i',
    video,
    '-frames:v',
    '1',
    '-vf',
    `scale=${QA_FRAME_WIDTH}:-2:flags=lanczos`,
    file,
    '-frames:v',
    '1',
    '-vf',
    `scale=${FINGERPRINT.width}:${FINGERPRINT.height}:flags=area,format=gray`,
    '-f',
    'rawvideo',
    'pipe:1',
  ]);
  return raw;
}

export async function checkDemo(name: string): Promise<QaFile> {
  const dir = outDir(name);
  const edl = await readJson<EdlFile>(join(dir, 'edl.json'));
  const video = `${videoBaseName(edl)}.mp4`;
  const videoPath = join(dir, video);
  const checks = plainChecks(
    edl,
    await probeDuration(videoPath),
    await meanVolume(videoPath),
    await findSyncMarkers(videoPath),
  );

  const approved = existsSync(approvedFile(name)) ? await readJson<FingerprintFile>(approvedFile(name)) : undefined;
  const qaDir = join(dir, 'qa');
  await rm(qaDir, { recursive: true, force: true });
  await mkdir(qaDir, { recursive: true });
  const frames: QaFrame[] = [];
  const fingerprints: FingerprintFile = { demo: name, frames: {} };
  let n = 0;
  for (const segment of edl.segments) {
    const parts = segment.narration?.parts ?? [];
    const first = parts[0];
    const last = parts.at(-1);
    if (!segment.narration || !first || !last) {
      continue;
    }
    // What viewers see as the first words are spoken, and as the line finishes.
    const moments = [
      { at: 'start' as const, time: first.start + Math.min(QA_START_OFFSET, first.duration / 2) },
      { at: 'end' as const, time: Math.max(0, last.start + last.duration - 0.15) },
    ];
    n++;
    for (const moment of moments) {
      const file = join('qa', `${String(n).padStart(2, '0')}-${segment.id}-${moment.at}.png`);
      const fingerprint = await extractFrame(videoPath, moment.time, join(dir, file));
      const key = frameKey({ id: segment.id, at: moment.at });
      fingerprints.frames[key] = fingerprint.toString('base64');
      const before = approved?.frames[key];
      frames.push({
        id: segment.id,
        say: segment.narration.text,
        at: moment.at,
        time: Math.round(moment.time * 1000) / 1000,
        file,
        changed: frameChanged(before === undefined ? undefined : Buffer.from(before, 'base64'), fingerprint),
      });
    }
  }
  await writeJson(join(qaDir, 'fingerprints.json'), fingerprints);

  const qa: QaFile = {
    demo: name,
    video,
    passed: checks.every(check => check.passed || check.severity === 'warning'),
    checks,
    approved: approved !== undefined,
    frames,
  };
  await writeJson(join(dir, 'qa.json'), qa);
  for (const check of checks) {
    const verdict = check.passed ? 'PASS' : check.severity === 'warning' ? 'WARN' : 'FAIL';
    console.log(`[${name}] check ${verdict} ${check.name}: ${check.detail}`);
  }
  const changed = frames.filter(frame => frame.changed).length;
  console.log(
    `[${name}] ${frames.length} QA frames in ${join(dir, 'qa')}: ` +
      (approved ? `${changed} changed since they were approved` : 'none approved yet, review them all'),
  );
  return qa;
}

/** Record the current QA frames as reviewed: later checks only flag frames that differ from them. */
export async function approveDemo(name: string): Promise<void> {
  const file = join(outDir(name), 'qa', 'fingerprints.json');
  if (!existsSync(file)) {
    throw new Error(`${name} has no QA frames to approve; build or check it first`);
  }
  const fingerprints = await readJson<FingerprintFile>(file);
  await writeJson(approvedFile(name), fingerprints);
  console.log(`[${name}] approved ${Object.keys(fingerprints.frames).length} frames in ${approvedFile(name)}`);
}
