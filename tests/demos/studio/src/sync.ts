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

// Stage 1, sync. Playwright says neither when its video starts nor how its frames map to the
// clock: in practice the file runs a second or so longer than the window. So the recorder
// flashes a small magenta square in the bottom-right corner after start-up and again after the
// last step, and notes the clock time of each. This stage finds both in the video; two points
// give the mapping, and every step time in record.json is turned into seconds into raw.webm.
//
// The marker must never reach the finished video. Start-up ends before the first one, and no
// step time comes closer than MARKER_GUARD to either: a step that ends a few milliseconds
// before the last marker would otherwise be cut on a frame that shows it, and that frame is
// the one held while the last line is spoken.

import { join } from 'node:path';

import {
  type EventsFile,
  loadRecord,
  outDir,
  type RecordedStep,
  type RecordFile,
  run,
  STARTUP_STEP_ID,
  writeJson,
} from './project.ts';

/** A run of frames showing the marker, in seconds into the video: its first frame, and the first frame after it. */
export interface MarkerSpan {
  start: number;
  end: number;
}

/** No step time comes closer to a marker than this: two frames of a 25 fps recording, more than a cut is ever off by. */
export const MARKER_GUARD = 0.08;

/** Read the marker runs from ffmpeg's signalstats output for the bottom-right corner. */
export function parseSyncMarkers(stderr: string): MarkerSpan[] {
  const spans: MarkerSpan[] = [];
  let current: MarkerSpan | undefined;
  let time = 0;
  let u = 0;
  let lastHit = -Infinity;
  let showing = false;
  for (const line of stderr.split('\n')) {
    const frame = /pts_time:([\d.]+)/.exec(line);
    if (frame) {
      time = Number(frame[1]);
      continue;
    }
    const uMatch = /lavfi\.signalstats\.UAVG=([\d.]+)/.exec(line);
    if (uMatch) {
      u = Number(uMatch[1]);
      continue;
    }
    const vMatch = /lavfi\.signalstats\.VAVG=([\d.]+)/.exec(line);
    if (!vMatch) {
      continue;
    }
    // Magenta is high in both chroma channels; the app's own corner never is.
    if (u > 180 && Number(vMatch[1]) > 190) {
      if (!current || time - lastHit > 0.25) {
        current = { start: time, end: time };
        spans.push(current);
      }
      current.end = time;
      lastHit = time;
      showing = true;
    } else if (showing && current) {
      current.end = time;
      showing = false;
    }
  }
  return spans;
}

/** Each run of frames showing the marker in the video. */
export async function findSyncMarkers(video: string): Promise<MarkerSpan[]> {
  const { stderr } = await run('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    video,
    '-vf',
    'crop=10:10:iw-10:ih-10,signalstats,metadata=print',
    '-f',
    'null',
    '-',
  ]);
  return parseSyncMarkers(stderr);
}

/** Map clock milliseconds to video seconds from matched (clock, video) pairs. */
export function clockToVideo(pairs: Array<{ clock: number; video: number }>): (clock: number) => number {
  const [first, second] = pairs;
  if (!first) {
    throw new Error('No sync marker found in the recording');
  }
  const rate = second ? (second.video - first.video) / ((second.clock - first.clock) / 1000) : 1;
  return clock => first.video + ((clock - first.clock) / 1000) * rate;
}

function round(value: number): number {
  return Math.round(Math.max(0, value) * 1000) / 1000;
}

/**
 * The recording's steps in seconds into the video, with start-up as a first wait step from the
 * first frame to just before the first marker. Step times stay clear of both markers.
 */
export function toEvents(record: RecordFile, found: MarkerSpan[]): EventsFile {
  if (found.length !== record.markers.length) {
    throw new Error(
      `${record.demo}: expected ${record.markers.length} sync marker(s) in ${record.video}, found ${found.length}; record it again`,
    );
  }
  const toVideo = clockToVideo(record.markers.map((clock, index) => ({ clock, video: found[index].start })));
  const first = found[0];
  const last = found.length > 1 ? found.at(-1) : undefined;
  const earliest = first.end + MARKER_GUARD;
  const latest = last ? last.start - MARKER_GUARD : Infinity;
  const clear = (clock: number): number => round(Math.min(Math.max(toVideo(clock), earliest), latest));
  const time = (clock: number | undefined): number | undefined => (clock === undefined ? undefined : clear(clock));
  const events: RecordedStep[] = [
    { id: STARTUP_STEP_ID, type: 'wait', start: 0, end: round(first.start - MARKER_GUARD) },
    ...record.steps.map(step => ({
      ...step,
      start: clear(step.start),
      end: clear(step.end),
      cue: time(step.cue),
      click: time(step.click),
    })),
  ];
  return {
    demo: record.demo,
    product: record.product,
    appVersion: record.appVersion,
    video: record.video,
    recordedAt: record.recordedAt,
    events,
  };
}

export async function syncDemo(name: string): Promise<EventsFile> {
  const dir = outDir(name);
  const record = await loadRecord(name);
  if (!record.passed || record.rehearsal) {
    throw new Error(`${name} has no clean recording (${record.error ?? 'it was a rehearsal'}); record it again`);
  }
  const events = toEvents(record, await findSyncMarkers(join(dir, record.video)));
  await writeJson(join(dir, 'events.json'), events);
  console.log(`[${name}] sync: ${events.events.length - 1} steps, ${events.events.at(-1)?.end.toFixed(1)}s recorded`);
  return events;
}
