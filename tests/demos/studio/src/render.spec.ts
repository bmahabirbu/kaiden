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

import type { EdlFile } from './project.ts';
import { buildFfmpegArgs, LOUDNESS, videoBaseName } from './render.ts';

function edl(file: string | undefined): EdlFile {
  return {
    demo: 'demo',
    title: 'Demo',
    product: 'App',
    appVersion: '1.2.3',
    totalSeconds: 9.5,
    segments: [
      {
        id: 'startup',
        kind: 'wait',
        srcIn: 0,
        srcOut: 20,
        speed: 10,
        preHold: 0,
        hold: 0,
        outStart: 0,
        outDuration: 2,
      },
      {
        id: 'open',
        kind: 'show',
        srcIn: 20,
        srcOut: 24,
        speed: 1,
        preHold: 0.5,
        hold: 0.5,
        outStart: 2,
        outDuration: 5,
        narration: {
          text: 'Select Create.',
          parts: [{ text: 'Select Create.', file, duration: 1, start: 2.25, position: 'bottom' }],
        },
      },
      {
        id: 'endcard',
        kind: 'endcard',
        srcIn: 0,
        srcOut: 0,
        speed: 1,
        preHold: 0,
        hold: 0,
        outStart: 7,
        outDuration: 2.5,
      },
    ],
  };
}

function filters(args: string[]): string {
  return args[args.indexOf('-filter_complex') + 1];
}

describe('buildFfmpegArgs', () => {
  test('cuts each segment from the recording, speeds waits up and holds frames as planned', () => {
    const args = buildFfmpegArgs(edl('voice/a.wav'), 'raw.webm', 'endcard.png', [], 'out.mp4');

    expect(args.join(' ')).toContain('-ss 0 -to 20 -i raw.webm');
    expect(args.join(' ')).toContain('-ss 20 -to 24 -i raw.webm');
    expect(filters(args)).toContain('[0:v]setpts=(PTS-STARTPTS)/10');
    expect(filters(args)).toContain('tpad=start_mode=clone:start_duration=0.500:stop_mode=clone:stop_duration=0.700');
    expect(filters(args)).toContain('trim=end_frame=150');
    expect(filters(args)).toContain('[v0][v1][v2]concat=n=3:v=1:a=0[vcat]');
    expect(args.at(-1)).toBe('out.mp4');
  });

  test('delays each narration clip to its place, levels the mix, and finds the clip through the cache', () => {
    const args = buildFfmpegArgs(
      edl('voice/a.wav'),
      'raw.webm',
      'endcard.png',
      [],
      'out.mp4',
      file => `/cache/${file}`,
    );

    expect(args).toContain('/cache/voice/a.wav');
    expect(filters(args)).toContain('adelay=2250:all=1');
    expect(filters(args)).toContain(LOUDNESS);
    expect(filters(args)).toContain('atrim=duration=9.5[aout]');
  });

  test('a silent demo gets an empty sound track and nothing to level', () => {
    const args = buildFfmpegArgs(edl(undefined), 'raw.webm', 'endcard.png', [], 'out.mp4');

    expect(args).toContain('anullsrc=r=48000:cl=mono');
    expect(filters(args)).not.toContain(LOUDNESS);
    expect(filters(args)).toContain('[3:a]atrim=duration=9.5[aout]');
  });

  test('shows each overlay only between its start and end', () => {
    const overlays = [
      { file: 'label.png', start: 0, end: 2 },
      { file: 'cue.png', start: 2.25, end: 3.25 },
    ];

    const args = buildFfmpegArgs(edl(undefined), 'raw.webm', 'endcard.png', overlays, 'out.mp4');

    expect(filters(args)).toContain("[vcat][3:v]overlay=0:0:enable='between(t,0.000,2.000)'[o0]");
    expect(filters(args)).toContain("[o0][4:v]overlay=0:0:enable='between(t,2.250,3.250)'[vout]");
  });
});

test('the video is named after the demo and the application version', () => {
  expect(videoBaseName({ demo: 'add-a-skill', appVersion: '0.5.0-next' })).toBe('add-a-skill-v0.5.0-next');
});
