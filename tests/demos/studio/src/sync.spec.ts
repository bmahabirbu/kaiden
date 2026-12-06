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
import { clockToVideo, toEvents } from './sync.ts';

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

  test('maps every step time onto the video and puts start-up first, from the first frame', () => {
    const events = toEvents(record, [2, 12]);

    expect(events.product).toBe('App');
    expect(events.events).toEqual([
      { id: 'startup', type: 'wait', start: 0, end: 2.5 },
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

  test('refuses a video that does not show every marker', () => {
    expect(() => toEvents(record, [2])).toThrow('expected 2 sync marker(s) in raw.webm, found 1');
  });
});
