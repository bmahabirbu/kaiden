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

import { describe, expect, test } from 'vitest';

import type { RecordFile } from './project.ts';
import { clockToVideo, MARKER_GUARD, parseSyncMarkers, toEvents } from './sync.ts';

describe('clockToVideo', () => {
  test("with one marker, the video runs at the clock's pace from it", () => {
    const toVideo = clockToVideo([{ clock: 10_000, video: 1.5 }]);

    expect(toVideo(10_000)).toBe(1.5);
    expect(toVideo(12_000)).toBe(3.5);
  });

  test('with two markers, times in between are stretched to fit both', () => {
    const toVideo = clockToVideo([
      { clock: 10_000, video: 1 },
      { clock: 20_000, video: 12 },
    ]);

    expect(toVideo(15_000)).toBeCloseTo(6.5);
  });

  test('needs at least one marker', () => {
    expect(() => clockToVideo([])).toThrow('No sync marker found');
  });
});

/** ffmpeg's signalstats output for one frame of the corner: magenta, or the app's own dark corner. */
function frame(time: number, marker: boolean): string {
  return [
    `[Parsed_metadata_2 @ 0x1] frame:0 pts:0 pts_time:${time}`,
    `[Parsed_metadata_2 @ 0x1] lavfi.signalstats.UAVG=${marker ? 212 : 128}`,
    `[Parsed_metadata_2 @ 0x1] lavfi.signalstats.VAVG=${marker ? 222 : 128}`,
  ].join('\n');
}

describe('parseSyncMarkers', () => {
  test('gives each run of marker frames its first frame and the first frame after it', () => {
    const stderr = [
      frame(0.52, false),
      frame(0.56, true),
      frame(0.76, true),
      frame(0.92, true),
      frame(0.96, false),
      frame(5, false),
      frame(17.88, true),
      frame(17.92, true),
      frame(17.96, false),
    ].join('\n');

    expect(parseSyncMarkers(stderr)).toEqual([
      { start: 0.56, end: 0.96 },
      { start: 17.88, end: 17.96 },
    ]);
  });

  test('a frame that misses inside a flash does not split it', () => {
    const stderr = [frame(1, true), frame(1.04, false), frame(1.08, true), frame(1.12, false)].join('\n');

    expect(parseSyncMarkers(stderr)).toEqual([{ start: 1, end: 1.12 }]);
  });

  test('a marker still showing on the last frame ends there', () => {
    expect(parseSyncMarkers([frame(3, true), frame(3.04, true)].join('\n'))).toEqual([{ start: 3, end: 3.04 }]);
  });

  test('finds nothing in a video without the marker', () => {
    expect(parseSyncMarkers([frame(0, false), frame(0.04, false)].join('\n'))).toEqual([]);
  });
});

describe('toEvents', () => {
  const record: RecordFile = {
    demo: 'demo',
    product: 'App',
    appVersion: '1.0.0',
    video: 'raw.webm',
    recordedAt: '2026-01-01T00:00:00.000Z',
    passed: true,
    readyAt: 10_500,
    markers: [10_000, 20_000],
    steps: [
      {
        id: 'open',
        type: 'show',
        start: 10_500,
        end: 14_000,
        cue: 11_000,
        click: 11_200,
        cursorAtCue: { x: 0.1, y: 0.9 },
        cursorAtEnd: { x: 0.5, y: 0.5 },
      },
      { id: 'pull', type: 'wait', start: 14_000, end: 19_000 },
    ],
  };

  const found = [
    { start: 2, end: 2.4 },
    { start: 12, end: 12.4 },
  ];

  test('maps every step time onto the video and puts start-up first, ending before the first marker', () => {
    const events = toEvents(record, found);

    expect(events.product).toBe('App');
    expect(events.events).toEqual([
      { id: 'startup', type: 'wait', start: 0, end: 2 - MARKER_GUARD },
      {
        id: 'open',
        type: 'show',
        start: 2.5,
        end: 6,
        cue: 3,
        click: 3.2,
        cursorAtCue: { x: 0.1, y: 0.9 },
        cursorAtEnd: { x: 0.5, y: 0.5 },
      },
      { id: 'pull', type: 'wait', start: 6, end: 11, cue: undefined, click: undefined },
    ]);
  });

  test('keeps step times clear of both markers', () => {
    // The first step starts as the first marker goes, the last ends 20 ms before the second shows.
    const tight: RecordFile = {
      ...record,
      readyAt: 10_410,
      steps: [
        { id: 'open', type: 'show', start: 10_410, end: 14_000, cue: 10_420, click: 10_620 },
        { id: 'look', type: 'show', start: 14_000, end: 19_980, cue: 19_970 },
      ],
    };

    const [, open, look] = toEvents(tight, found).events;

    expect(open).toMatchObject({ start: 2.48, cue: 2.48, click: 2.62, end: 6 });
    expect(look).toMatchObject({ start: 6, cue: 11.92, end: 11.92 });
  });

  test('with one marker, only the start is kept clear', () => {
    const single: RecordFile = { ...record, markers: [10_000] };

    const events = toEvents(single, [found[0]]).events;

    expect(events.at(-1)).toMatchObject({ id: 'pull', end: 11 });
  });

  test('refuses a video that does not show every marker', () => {
    expect(() => toEvents(record, [found[0]])).toThrow('expected 2 sync marker(s) in raw.webm, found 1');
  });
});
