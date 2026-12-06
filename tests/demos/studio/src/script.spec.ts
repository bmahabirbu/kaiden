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

import { displayText, mergeScript, parseScript, splitAtCue } from './script.ts';

const SCRIPT = `---
title: Add a skill
target: 35
voice: af_heart
---

# Notes for people, ignored

## Script

<!-- a note that is never spoken -->

### open-settings

Skills teach your agents.
You will find them in Settings. |

### provision

Label: Starting the sandbox

## Reusing it

- not part of the script
`;

describe('parseScript', () => {
  test('reads the settings, and the words and labels of each step', () => {
    expect(parseScript(SCRIPT, 'demo.md')).toEqual({
      title: 'Add a skill',
      targetSeconds: 35,
      voice: 'af_heart',
      steps: [
        { id: 'open-settings', say: 'Skills teach your agents. You will find them in Settings. |' },
        { id: 'provision', label: 'Starting the sandbox' },
      ],
    });
  });

  test('leaves the length open and uses the default voice when the settings do not say', () => {
    const script = parseScript('---\ntitle: Short\n---\n## Script\n### one\nHello.\n', 'demo.md');

    expect(script.targetSeconds).toBeUndefined();
    expect(script.voice).toBe('af_heart');
  });

  test.each([
    ['no settings block', '## Script\n### one\nHello.\n', 'start with a settings block'],
    ['no title', '---\ntarget: 10\n---\n## Script\n', 'needs a title'],
    ['an unknown setting', '---\ntitle: A\nspeed: 2\n---\n## Script\n', 'unknown setting "speed: 2"'],
    ['a target that is not a number', '---\ntitle: A\ntarget: long\n---\n## Script\n', 'target must be a number'],
    ['no script section', '---\ntitle: A\n---\n### one\n', 'no "## Script" section'],
    ['words before the first step', '---\ntitle: A\n---\n## Script\nHello.\n', 'comes before the first step'],
    ['a list under a step', '---\ntitle: A\n---\n## Script\n### one\n- a note\n', 'is not narration'],
    ['a step id with capitals', '---\ntitle: A\n---\n## Script\n### One\n', 'must be lowercase'],
    ['the same step twice', '---\ntitle: A\n---\n## Script\n### one\n### one\n', 'appears twice'],
    ['two cue marks in a line', '---\ntitle: A\n---\n## Script\n### one\nA. | B. | C.\n', 'more than one |'],
  ])('rejects %s', (_case, text, message) => {
    expect(() => parseScript(text, 'demo.md')).toThrow(message);
  });
});

describe('mergeScript', () => {
  const script = parseScript(SCRIPT, 'demo.md');

  test('pairs each action with its words', () => {
    const steps = mergeScript(
      [
        { id: 'open-settings', type: 'show' },
        { id: 'provision', type: 'wait' },
      ],
      script,
      'demo.md',
      'demo.demo.ts',
    );

    expect(steps).toEqual([
      { id: 'open-settings', type: 'show', say: 'Skills teach your agents. You will find them in Settings. |' },
      { id: 'provision', type: 'wait', say: undefined, label: 'Starting the sandbox' },
    ]);
  });

  test('names the steps missing from either side', () => {
    expect(() => mergeScript([{ id: 'open-settings', type: 'show' }], script, 'demo.md', 'demo.demo.ts')).toThrow(
      'in the script but not in demo.demo.ts: provision',
    );
    expect(() =>
      mergeScript(
        [
          { id: 'open-settings', type: 'show' },
          { id: 'provision', type: 'wait' },
          { id: 'done', type: 'show' },
        ],
        script,
        'demo.md',
        'demo.demo.ts',
      ),
    ).toThrow('missing from the script: done');
  });

  test('says so when only the order differs', () => {
    expect(() =>
      mergeScript(
        [
          { id: 'provision', type: 'wait' },
          { id: 'open-settings', type: 'show' },
        ],
        script,
        'demo.md',
        'the recording',
      ),
    ).toThrow('order differs; the recording runs provision, open-settings');
  });

  test.each([
    ['a wait step without a label', 'wait', 'wait step "open-settings" needs a "Label: ..." line'],
    ['a show step with a label', 'show', '"provision" plays at normal speed'],
  ] as const)('rejects %s', (_case, type, message) => {
    expect(() =>
      mergeScript(
        [
          { id: 'open-settings', type },
          { id: 'provision', type },
        ],
        script,
        'demo.md',
        'demo.demo.ts',
      ),
    ).toThrow(message);
  });

  test('rejects a cue mark in a wait step, which has no click to line up with', () => {
    const waiting = parseScript('---\ntitle: A\n---\n## Script\n### pull\nLabel: Pulling\nWait. | Done.\n', 'demo.md');

    expect(() => mergeScript([{ id: 'pull', type: 'wait' }], waiting, 'demo.md', 'demo.demo.ts')).toThrow(
      'its line cannot have a |',
    );
  });
});

describe('splitAtCue', () => {
  test.each([
    ['Select Create. | The wizard opens.', { before: 'Select Create.', after: 'The wizard opens.' }],
    ['Select Create. |', { before: 'Select Create.', after: '' }],
    ['The wizard has five steps.', { before: '', after: 'The wizard has five steps.' }],
  ])('splits %j', (say, expected) => {
    expect(splitAtCue(say)).toEqual(expected);
  });

  test('the subtitle shows the line without its cue mark', () => {
    expect(displayText('Select Create. | The wizard opens.')).toBe('Select Create. The wizard opens.');
  });
});
