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

import { buildEdl, PLAN, splitAtCue, subtitlePosition, trimFreezes } from './plan.ts';
import { type Demo, type EventsFile, type RecordedStep, VIDEO, type VoiceFile } from './project.ts';

function events(steps: RecordedStep[]): EventsFile {
  return {
    demo: 'demo',
    product: 'App',
    appVersion: '1.0.0',
    video: 'raw.webm',
    recordedAt: '2026-01-01T00:00:00.000Z',
    events: [{ id: 'startup', type: 'wait', start: 0, end: 2 }, ...steps],
  };
}

function demo(steps: Demo['steps'], targetSeconds?: number): Demo {
  return { name: 'demo', title: 'Demo', voice: 'af_heart', targetSeconds, steps };
}

const OPEN: RecordedStep = { id: 'open', type: 'show', start: 2, end: 6, cue: 3, click: 3.2 };
const OPEN_VOICE: VoiceFile = {
  voice: 'af_heart',
  clips: [
    {
      id: 'open',
      text: 'Select Create. The wizard opens.',
      before: { text: 'Select Create.', file: 'voice/a.wav', duration: 1 },
      after: { text: 'The wizard opens.', file: 'voice/b.wav', duration: 1.5 },
    },
  ],
};
const OPEN_DEMO = demo([{ id: 'open', type: 'show', say: 'Select Create. | The wizard opens.' }]);

describe('trimFreezes', () => {
  test('cuts a long freeze down to a short pause', () => {
    expect(trimFreezes(0, 10, [{ start: 2, end: 8 }])).toEqual([
      [0, 2 + PLAN.keepFrozen / 2],
      [8 - PLAN.keepFrozen / 2, 10],
    ]);
  });

  test('keeps a freeze shorter than the limit, and only counts the part inside the span', () => {
    expect(trimFreezes(0, 10, [{ start: 2, end: 3 }])).toEqual([[0, 10]]);
    expect(trimFreezes(5, 10, [{ start: 0, end: 6 }])).toEqual([[5, 10]]);
  });
});

describe('splitAtCue', () => {
  test('splits the piece the cue falls in', () => {
    expect(
      splitAtCue(
        [
          [0, 4],
          [6, 9],
        ],
        2,
      ),
    ).toEqual({
      before: [[0, 2]],
      after: [
        [2, 4],
        [6, 9],
      ],
    });
  });

  test('a cue at the very end still leaves a frame to hold for the words after it', () => {
    expect(splitAtCue([[0, 4]], 4)).toEqual({ before: [], after: [[0, 4]] });
  });
});

test('a subtitle moves to the top only when the cursor works at the bottom of the window', () => {
  expect(subtitlePosition(undefined)).toBe('bottom');
  expect(subtitlePosition({ x: 0.5, y: 0.4 })).toBe('bottom');
  expect(subtitlePosition({ x: 0.5, y: 0.9 })).toBe('top');
});

describe('buildEdl', () => {
  test('places the words before the cue so they end just before it, and the words after it a pause after the screen changes', () => {
    const edl = buildEdl(OPEN_DEMO, events([OPEN]), OPEN_VOICE, [], [3.5]);

    const step = edl.segments.find(segment => segment.id === 'open');
    const [before, after] = step?.narration?.parts ?? [];
    expect(step?.cueAt).toBeCloseTo(3.35);
    expect(before.start + before.duration).toBeCloseTo(3.35 - PLAN.beforeCue);
    expect(step?.changeAt).toBeCloseTo(3.95);
    expect(after.start).toBeCloseTo(3.95 + PLAN.pauseAfterChange);
  });

  test("ignores what changes between the cursor arriving and the click: only the click's result counts", () => {
    const edl = buildEdl(OPEN_DEMO, events([OPEN]), OPEN_VOICE, [], [3.0, 3.6]);

    const step = edl.segments.find(segment => segment.id === 'open');
    expect(step?.changeAt).toBeCloseTo(3.35 + (3.6 - 2.9));
    expect(step?.narration?.parts[1].start).toBeCloseTo(4.05 + PLAN.pauseAfterChange);
  });

  test('when the click changes nothing visible, the words after it start a fixed time after the cue', () => {
    const edl = buildEdl(OPEN_DEMO, events([OPEN]), OPEN_VOICE, [], []);

    const step = edl.segments.find(segment => segment.id === 'open');
    expect(step?.changeAt).toBeUndefined();
    expect(step?.narration?.parts[1].start).toBeCloseTo(3.35 + PLAN.afterCue);
  });

  test('holds the last frame until the words after the cue are finished', () => {
    const long: VoiceFile = {
      voice: 'af_heart',
      clips: [{ id: 'open', text: 'A long line.', after: { text: 'A long line.', duration: 6 } }],
    };

    const edl = buildEdl(OPEN_DEMO, events([OPEN]), long, [], [3.5]);

    const last = edl.segments.findLast(segment => segment.kind === 'show');
    const line = edl.segments.find(segment => segment.id === 'open')?.narration?.parts[0];
    expect(last && line && last.outStart + last.outDuration - PLAN.finalHold).toBeGreaterThanOrEqual(
      (line?.start ?? 0) + 6 + PLAN.narrationTail - 1 / VIDEO.fps,
    );
  });

  test('puts the subtitle at the top when the cursor is in the bottom of the window', () => {
    const low: RecordedStep = { ...OPEN, cursorAtCue: { x: 0.5, y: 0.9 }, cursorAtEnd: { x: 0.5, y: 0.3 } };

    const edl = buildEdl(OPEN_DEMO, events([low]), OPEN_VOICE, [], [3.5]);

    const parts = edl.segments.find(segment => segment.id === 'open')?.narration?.parts ?? [];
    expect(parts.map(part => part.position)).toEqual(['top', 'bottom']);
  });

  test('squeezes a wait to about two seconds and says how much it was sped up', () => {
    const edl = buildEdl(
      demo([{ id: 'pull', type: 'wait', label: 'Pulling the image' }]),
      events([{ id: 'pull', type: 'wait', start: 2, end: 22 }]),
      { voice: 'af_heart', clips: [] },
      [],
      [],
    );

    const wait = edl.segments.find(segment => segment.id === 'pull');
    expect(wait?.speed).toBe(10);
    expect(wait?.outDuration).toBeCloseTo(PLAN.maxWaitSeconds + PLAN.finalHold);
    expect(wait?.label).toBe('Pulling the image · 10× speed');
  });

  test('cuts a wait too long for the top speed to its last stretch', () => {
    const edl = buildEdl(
      demo([{ id: 'pull', type: 'wait', label: 'Pulling the image' }]),
      events([{ id: 'pull', type: 'wait', start: 2, end: 102 }]),
      { voice: 'af_heart', clips: [] },
      [],
      [],
    );

    const wait = edl.segments.find(segment => segment.id === 'pull');
    expect(wait?.speed).toBe(PLAN.maxSpeed);
    expect(wait?.srcIn).toBe(102 - PLAN.maxWaitSeconds * PLAN.maxSpeed);
    expect(wait?.label).toBe('Pulling the image · 1 min 40 s, sped up');
  });

  test('labels start-up with the product, ends on the end card, and adds up to whole frames', () => {
    const slow = events([OPEN]);
    slow.events[0].end = 20;
    slow.events[1] = { ...OPEN, start: 20, end: 24, cue: 21, click: 21.2 };

    const edl = buildEdl(OPEN_DEMO, slow, OPEN_VOICE, [], [21.5]);

    expect(edl.segments[0].label).toBe('Starting App · 10× speed');
    expect(edl.segments.at(-1)).toMatchObject({ kind: 'endcard', outDuration: PLAN.endCardSeconds });
    const total = edl.segments.reduce((seconds, segment) => seconds + segment.outDuration, 0);
    expect(edl.totalSeconds).toBeCloseTo(total, 2);
    expect(Math.abs(edl.totalSeconds * VIDEO.fps - Math.round(edl.totalSeconds * VIDEO.fps))).toBeLessThan(0.05);
  });

  test('start-up stops at its own end: the stretch up to the first step shows the sync marker', () => {
    const gap = events([{ ...OPEN, start: 2.6, end: 6, cue: 3.4, click: 3.6 }]);

    const edl = buildEdl(OPEN_DEMO, gap, OPEN_VOICE, [], []);

    expect(edl.segments[0]).toMatchObject({ id: 'startup', srcIn: 0, srcOut: 2 });
    expect(edl.segments[1]).toMatchObject({ id: 'open', srcIn: 2.6 });
  });

  test('carries the target only when the script sets one', () => {
    expect(buildEdl(OPEN_DEMO, events([OPEN]), OPEN_VOICE, [], []).targetSeconds).toBeUndefined();
    const timed = demo(OPEN_DEMO.steps, 30);
    expect(buildEdl(timed, events([OPEN]), OPEN_VOICE, [], []).targetSeconds).toBe(30);
  });
});
