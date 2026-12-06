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

import { balance, buildCues, cuesFor, MAX_LINE, toSrt, wrap } from './subs.ts';

describe('wrap', () => {
  test('keeps every line within the width', () => {
    const lines = wrap('Networking sets what the agent can reach. The developer preset allows registries.');

    expect(lines.length).toBeGreaterThan(1);
    expect(lines.every(line => line.length <= MAX_LINE)).toBe(true);
    expect(lines.join(' ')).toBe('Networking sets what the agent can reach. The developer preset allows registries.');
  });

  test('gives a word longer than the width its own line', () => {
    expect(wrap('see averyveryverylongword now', 8)).toEqual(['see', 'averyveryverylongword', 'now']);
  });
});

describe('balance', () => {
  test('leaves a short line alone', () => {
    expect(balance('Select Create.')).toEqual(['Select Create.']);
  });

  test('splits two lines near the middle rather than filling the first', () => {
    const [first, second] = balance('Give it a name, a short description, and the instructions to follow.');

    expect(Math.abs(first.length - second.length)).toBeLessThan(10);
    expect(Math.max(first.length, second.length)).toBeLessThanOrEqual(MAX_LINE);
  });
});

describe('cuesFor', () => {
  test('shows a line that fits in two lines as one cue, for as long as it is spoken', () => {
    expect(cuesFor('Open the Skills tab.', 4, 1.5, 'top')).toEqual([
      { start: 4, end: 5.5, lines: ['Open the Skills tab.'], position: 'top' },
    ]);
  });

  test('splits a long line into cues of two lines that share its time by their length', () => {
    const text =
      'The Shell Terminal gives you a plain shell. Your project is here, along with a dot kaiden folder that saves the sandbox settings.';

    const cues = cuesFor(text, 10, 8);

    expect(cues.length).toBeGreaterThan(1);
    expect(cues.every(cue => cue.lines.length <= 2 && cue.position === 'bottom')).toBe(true);
    expect(cues[0].start).toBe(10);
    expect(cues.at(-1)?.end).toBeCloseTo(18);
    cues.slice(1).forEach((cue, index) => expect(cue.start).toBeCloseTo(cues[index].end));
  });
});

test('buildCues takes one cue per narration clip, where the plan put its subtitle', () => {
  const cues = buildCues({
    demo: 'demo',
    title: 'Demo',
    product: 'App',
    appVersion: '1.0.0',
    totalSeconds: 10,
    segments: [
      {
        id: 'open',
        kind: 'show',
        srcIn: 0,
        srcOut: 5,
        speed: 1,
        preHold: 0,
        hold: 0,
        outStart: 0,
        outDuration: 5,
        narration: {
          text: 'Select Create. The wizard opens.',
          parts: [
            { text: 'Select Create.', duration: 1, start: 0.5, position: 'bottom' },
            { text: 'The wizard opens.', duration: 1.2, start: 2.5, position: 'top' },
          ],
        },
      },
    ],
  });

  expect(cues).toEqual([
    { start: 0.5, end: 1.5, lines: ['Select Create.'], position: 'bottom' },
    { start: 2.5, end: 3.7, lines: ['The wizard opens.'], position: 'top' },
  ]);
});

test('toSrt numbers the cues and writes times as hours, minutes, seconds and milliseconds', () => {
  const srt = toSrt([
    { start: 0.5, end: 1.5, lines: ['Select Create.'], position: 'bottom' },
    { start: 62.25, end: 3661.004, lines: ['One', 'Two'], position: 'top' },
  ]);

  expect(srt).toBe('1\n00:00:00,500 --> 00:00:01,500\nSelect Create.\n\n2\n00:01:02,250 --> 01:01:01,004\nOne\nTwo\n');
});
