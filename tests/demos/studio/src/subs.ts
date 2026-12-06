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

// Stage 4, subtitles. Cues come from the narration clips placed on the edited timeline:
// at most two lines of 42 characters per cue, each cue lasting as long as its speech. A line
// split by `|` gets separate cues for the words before and after the step's action.

import { writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import { type EdlFile, outDir, readJson, type SubtitleCue, type SubtitlePosition, writeJson } from './project.ts';

export const MAX_LINE = 42;

/** Wrap words into lines of at most `width` characters (a longer single word gets its own line). */
export function wrap(text: string, width = MAX_LINE): string[] {
  const lines: string[] = [];
  let line = '';
  for (const word of text.split(/\s+/).filter(Boolean)) {
    if (line && line.length + 1 + word.length > width) {
      lines.push(line);
      line = word;
    } else {
      line = line ? `${line} ${word}` : word;
    }
  }
  if (line) {
    lines.push(line);
  }
  return lines;
}

/** Split two lines of text at the space that best balances their lengths. */
export function balance(text: string): string[] {
  if (text.length <= MAX_LINE) {
    return [text];
  }
  let best: string[] = wrap(text);
  let bestWidth = Math.max(...best.map(line => line.length));
  for (let i = 0; i < text.length; i++) {
    if (text[i] !== ' ') {
      continue;
    }
    const pair = [text.slice(0, i), text.slice(i + 1)];
    const width = Math.max(pair[0].length, pair[1].length);
    if (width <= MAX_LINE && (best.length > 2 || width < bestWidth)) {
      best = pair;
      bestWidth = width;
    }
  }
  return best;
}

/** One narration line becomes one cue, or several when it needs more than two lines. */
export function cuesFor(
  text: string,
  start: number,
  duration: number,
  position: SubtitlePosition = 'bottom',
): SubtitleCue[] {
  const balanced = balance(text);
  if (balanced.length <= 2) {
    return [{ start, end: start + duration, lines: balanced, position }];
  }
  const lines = wrap(text);
  const groups: string[][] = [];
  for (let i = 0; i < lines.length; i += 2) {
    groups.push(lines.slice(i, i + 2));
  }
  // Shares are counted over the groups themselves, so the last cue ends exactly when the speech does.
  const totalChars = groups.reduce((total, group) => total + group.join(' ').length, 0);
  const cues: SubtitleCue[] = [];
  let cursor = start;
  for (const group of groups) {
    const share = (group.join(' ').length / totalChars) * duration;
    cues.push({ start: cursor, end: cursor + share, lines: group, position });
    cursor += share;
  }
  return cues;
}

export function buildCues(edl: EdlFile): SubtitleCue[] {
  return edl.segments.flatMap(segment =>
    (segment.narration?.parts ?? []).flatMap(part => cuesFor(part.text, part.start, part.duration, part.position)),
  );
}

function srtTime(seconds: number): string {
  const ms = Math.max(0, Math.round(seconds * 1000));
  const pad = (value: number, size = 2): string => String(value).padStart(size, '0');
  return `${pad(Math.floor(ms / 3_600_000))}:${pad(Math.floor(ms / 60_000) % 60)}:${pad(Math.floor(ms / 1000) % 60)},${pad(ms % 1000, 3)}`;
}

export function toSrt(cues: SubtitleCue[]): string {
  return cues
    .map((cue, index) => `${index + 1}\n${srtTime(cue.start)} --> ${srtTime(cue.end)}\n${cue.lines.join('\n')}\n`)
    .join('\n');
}

export async function subsDemo(name: string): Promise<SubtitleCue[]> {
  const dir = outDir(name);
  const edl = await readJson<EdlFile>(join(dir, 'edl.json'));
  const cues = buildCues(edl);
  await writeFile(join(dir, 'subtitles.srt'), toSrt(cues));
  await writeJson(join(dir, 'cues.json'), cues);
  console.log(`[${name}] subtitles: ${cues.length} cues`);
  return cues;
}
