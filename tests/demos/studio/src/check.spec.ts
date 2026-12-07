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

import { FRAME_CHANGE, frameChanged, MAX_SILENCE_SECONDS, MAX_STILL_SECONDS, plainChecks } from './check.ts';
import type { EdlFile, EdlSegment, NarrationPart } from './project.ts';

function segment(id: string, outStart: number, parts: NarrationPart[], extra: Partial<EdlSegment> = {}): EdlSegment {
  return {
    id,
    kind: 'show',
    srcIn: 0,
    srcOut: 1,
    speed: 1,
    preHold: 0,
    hold: 0,
    outStart,
    outDuration: 5,
    narration: parts.length ? { text: parts.map(part => part.text).join(' '), parts } : undefined,
    ...extra,
  };
}

function line(start: number, duration: number, file: string | undefined = 'voice/a.wav'): NarrationPart {
  return { text: 'Words.', file, duration, start, position: 'bottom' };
}

function edl(segments: EdlSegment[], targetSeconds?: number): EdlFile {
  return {
    demo: 'demo',
    title: 'Demo',
    product: 'App',
    appVersion: '1.0.0',
    targetSeconds,
    totalSeconds: 30,
    segments,
  };
}

function check(checks: ReturnType<typeof plainChecks>, name: string): (typeof checks)[number] | undefined {
  return checks.find(candidate => candidate.name.startsWith(name));
}

describe('plainChecks', () => {
  const clean = [segment('a', 0, [line(0.5, 2)]), segment('b', 5, [line(5.2, 2)])];

  test('passes a clean plan', () => {
    const checks = plainChecks(edl(clean, 30), 30, -20);

    expect(checks.every(candidate => candidate.passed)).toBe(true);
  });

  test('checks the length only when the script sets a target, and only as a warning', () => {
    expect(check(plainChecks(edl(clean), 30, -20), 'length')).toBeUndefined();
    expect(check(plainChecks(edl(clean, 20), 30, -20), 'length')).toMatchObject({
      passed: false,
      severity: 'warning',
      detail: '30.0s, target 20s (18.0–22.0s)',
    });
  });

  test('the sync marker showing in the video is an error that says when', () => {
    const checks = plainChecks(edl(clean), 30, -20, [{ start: 26.4, end: 29.5 }]);

    expect(check(checks, 'no sync marker')).toMatchObject({
      passed: false,
      severity: 'error',
      detail: 'the magenta sync square shows at 26.4–29.5s',
    });
  });

  test('overlapping narration is an error', () => {
    const checks = plainChecks(edl([segment('a', 0, [line(0.5, 3)]), segment('b', 2, [line(2, 1)])]), 30, -20);

    expect(check(checks, 'no overlapping narration')).toMatchObject({
      passed: false,
      severity: 'error',
      detail: 'overlaps at: b',
    });
  });

  test('a long silence between lines is a warning that says where', () => {
    const late = 2.5 + MAX_SILENCE_SECONDS + 1;
    const checks = plainChecks(edl([segment('a', 0, [line(0.5, 2)]), segment('b', 5, [line(late, 1)])]), 30, -20);

    expect(check(checks, 'no silence')).toMatchObject({
      passed: false,
      severity: 'warning',
      detail: `2.5–${late.toFixed(1)}s before "b"`,
    });
  });

  test('a frame held longer than the limit is a warning that names the step', () => {
    const held = segment('a', 0, [line(0.5, 2)], { preHold: 1, hold: MAX_STILL_SECONDS });

    expect(check(plainChecks(edl([held]), 30, -20), 'no still frame')).toMatchObject({
      passed: false,
      severity: 'warning',
      detail: `"a" holds a still frame for ${(MAX_STILL_SECONDS + 1).toFixed(1)}s`,
    });
  });

  test('a narrated video must have sound', () => {
    expect(check(plainChecks(edl(clean), 30, -20), 'narration is audible')).toMatchObject({ passed: true });
    expect(check(plainChecks(edl(clean), 30, -91), 'narration is audible')).toMatchObject({
      passed: false,
      severity: 'error',
    });
    expect(check(plainChecks(edl(clean), 30), 'narration is audible')).toMatchObject({ passed: false });
  });

  test('a silent demo is not checked for sound', () => {
    const silent = [segment('a', 0, [{ text: 'Words.', duration: 2, start: 0.5, position: 'bottom' }])];

    expect(check(plainChecks(edl(silent), 30, -91), 'narration is audible')).toBeUndefined();
  });
});

describe('frameChanged', () => {
  const frame = Uint8Array.from({ length: 144 }, (_value, index) => index);

  test('a frame with nothing approved to compare with counts as changed', () => {
    expect(frameChanged(undefined, frame)).toBe(true);
    expect(frameChanged(frame.slice(0, 10), frame)).toBe(true);
  });

  test('the same picture, or one with a little noise, is unchanged', () => {
    const noisy = frame.map(value => value + 2);
    noisy[7] += FRAME_CHANGE.cell + 10;

    expect(frameChanged(frame, Uint8Array.from(frame))).toBe(false);
    expect(frameChanged(frame, noisy)).toBe(false);
  });

  test('a few cells that changed a lot are a change: a dialog or a toast', () => {
    const dialog = Uint8Array.from(frame);
    dialog[10] += FRAME_CHANGE.cell + 10;
    dialog[11] += FRAME_CHANGE.cell + 10;

    expect(frameChanged(frame, dialog)).toBe(true);
  });

  test('a small difference everywhere is a change: another page', () => {
    expect(
      frameChanged(
        frame,
        frame.map(value => value + FRAME_CHANGE.mean + 1),
      ),
    ).toBe(true);
  });
});
