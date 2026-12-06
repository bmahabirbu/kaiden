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

import { applyPronunciations, estimateSeconds } from './voice.ts';

describe('applyPronunciations', () => {
  const dictionary = { MCP: 'M C P', 'SKILL.md': 'skill dot M D', Podman: 'pod man' };

  test('respells whole words, whatever their case', () => {
    expect(applyPronunciations('Add an mcp server to Podman.', dictionary)).toBe('Add an M C P server to pod man.');
  });

  test('leaves a word alone when the term is only part of it', () => {
    expect(applyPronunciations('The MCPs are listed.', dictionary)).toBe('The MCPs are listed.');
  });

  test('matches a term with punctuation in it literally', () => {
    expect(applyPronunciations('Open SKILL.md, not SKILLxmd.', dictionary)).toBe('Open skill dot M D, not SKILLxmd.');
  });
});

test('a silent line is timed at the speaking pace, with a short lead', () => {
  expect(estimateSeconds('Select Create Sandbox. The wizard has five steps.')).toBeCloseTo(0.3 + 8 / 2.5);
  expect(estimateSeconds('')).toBeCloseTo(0.3);
});
