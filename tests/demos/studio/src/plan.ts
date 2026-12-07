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

// Stage 3, plan the edit. No AI: show steps play at 1x, waits are squeezed to about two
// seconds (sped up, or cut to their last stretch when even 16x is too slow), and frozen
// stretches inside show steps are trimmed. Each line is placed around its step's cue (the
// click the `|` stands for): the words before it end as the click happens, with the frame
// before the click held while they play; the words after it start a short pause after the
// screen changes, so viewers take in the new screen before the voice talks about it, with the
// step's last frame held while they finish.

import { join } from 'node:path';

import {
  type Demo,
  type EdlFile,
  type EdlSegment,
  type EventsFile,
  type NarrationPart,
  outDir,
  type Point,
  readJson,
  run,
  STARTUP_STEP_ID,
  type SubtitlePosition,
  VIDEO,
  type VoiceFile,
  writeJson,
} from './project.ts';

export const PLAN = {
  /** A wait plays for at most this long in the finished video, unless narration needs longer. */
  maxWaitSeconds: 2,
  maxSpeed: 16,
  /** Narration starts at least this long after its segment starts, and the segment lasts this long after it ends. */
  narrationLead: 0.25,
  narrationTail: 0.35,
  /** The words before a cue end this long before it (the click comes 0.2s after the cue). */
  beforeCue: 0.1,
  /** The words after a cue start this long after the screen changes, so viewers take in the new screen first. */
  pauseAfterChange: 0.4,
  /** A change counts as the click's result when it comes within this long of the cue. */
  changeWindow: 2,
  /** How much of the picture must change to count (ffmpeg scene score): new pages and panels, not the cursor or typing. */
  changeThreshold: 0.01,
  /** When a click changes nothing visible, the words after its cue start this long after it: a typical change plus the pause. */
  afterCue: 0.9,
  /** The words after a cue never start sooner than this after it: the click itself comes at 0.2s. */
  minAfterCue: 0.5,
  /** The frame held before a cue is taken this long before it, as a margin for the sync between clock and video. */
  cueGuard: 0.1,
  /** Frozen stretches longer than this inside a show step are cut down to keepFrozen. */
  freezeMinSeconds: 1.6,
  keepFrozen: 0.6,
  /** Frame held at the end before the end card. */
  finalHold: 1,
  endCardSeconds: 2.5,
  /** A subtitle moves to the top of the frame when the cursor is lower than this fraction of the window. */
  subtitleKeepClear: 0.72,
};

export interface Freeze {
  start: number;
  end: number;
}

/** Find spans where nothing on screen changes, with ffmpeg's freezedetect. */
export async function detectFreezes(video: string): Promise<Freeze[]> {
  const { stderr } = await run('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    video,
    '-vf',
    `freezedetect=n=0.0002:d=${PLAN.freezeMinSeconds}`,
    '-map',
    '0:v',
    '-f',
    'null',
    '-',
  ]);
  const freezes: Freeze[] = [];
  let start: number | undefined;
  for (const line of stderr.split('\n')) {
    const startMatch = /freeze_start: ([\d.]+)/.exec(line);
    if (startMatch) {
      start = Number(startMatch[1]);
    }
    const endMatch = /freeze_end: ([\d.]+)/.exec(line);
    if (endMatch && start !== undefined) {
      freezes.push({ start, end: Number(endMatch[1]) });
      start = undefined;
    }
  }
  return freezes;
}

/** Times in the recording where the picture changes noticeably: a new page, panel or dialog. */
export async function detectChanges(video: string): Promise<number[]> {
  const { stderr } = await run('ffmpeg', [
    '-hide_banner',
    '-nostats',
    '-i',
    video,
    '-an',
    '-vf',
    `select='gt(scene,${PLAN.changeThreshold})',showinfo`,
    '-f',
    'null',
    '-',
  ]);
  return [...stderr.matchAll(/pts_time:([\d.]+)/g)].map(match => Number(match[1]));
}

/** Split [srcIn, srcOut] into the pieces left after trimming long freezes. */
export function trimFreezes(srcIn: number, srcOut: number, freezes: Freeze[]): Array<[number, number]> {
  const pieces: Array<[number, number]> = [];
  let cursor = srcIn;
  for (const freeze of freezes) {
    const start = Math.max(freeze.start, srcIn);
    const end = Math.min(freeze.end, srcOut);
    if (end - start < PLAN.freezeMinSeconds) {
      continue;
    }
    const keepUntil = start + PLAN.keepFrozen / 2;
    const resumeAt = end - PLAN.keepFrozen / 2;
    if (keepUntil > cursor) {
      pieces.push([cursor, keepUntil]);
    }
    cursor = Math.max(cursor, resumeAt);
  }
  if (srcOut > cursor) {
    pieces.push([cursor, srcOut]);
  }
  return pieces.filter(([a, b]) => b - a > 0.04);
}

function formatSeconds(seconds: number): string {
  const rounded = Math.round(seconds);
  return rounded >= 60 ? `${Math.floor(rounded / 60)} min ${rounded % 60} s` : `${rounded} s`;
}

type Piece = [number, number];

const MIN_PIECE = 0.04;

/** Split the pieces of a step at its cue: what plays before the click, and from the click on. */
export function splitAtCue(pieces: Piece[], cue: number): { before: Piece[]; after: Piece[] } {
  const before: Piece[] = [];
  const after: Piece[] = [];
  for (const [a, b] of pieces) {
    if (b <= cue) {
      before.push([a, b]);
    } else if (a >= cue) {
      after.push([a, b]);
    } else {
      before.push([a, cue]);
      after.push([cue, b]);
    }
  }
  const keep = (piece: Piece): boolean => piece[1] - piece[0] > MIN_PIECE;
  const split = { before: before.filter(keep), after: after.filter(keep) };
  // A cue at the very end still needs a frame to hold for the words after it.
  const last = split.before.at(-1);
  if (split.after.length === 0 && last) {
    split.before.pop();
    split.after.push(last);
  }
  return split;
}

function sum(pieces: Piece[]): number {
  return pieces.reduce((total, [a, b]) => total + (b - a), 0);
}

/** Subtitles sit at the bottom, unless that is where the cursor is working. */
export function subtitlePosition(cursor: Point | undefined): SubtitlePosition {
  return cursor && cursor.y > PLAN.subtitleKeepClear ? 'top' : 'bottom';
}

export function buildEdl(
  demo: Demo,
  events: EventsFile,
  voice: VoiceFile,
  freezes: Freeze[],
  changes: number[],
): EdlFile {
  const clips = new Map(voice.clips.map(clip => [clip.id, clip]));
  const labels = new Map(demo.steps.flatMap(step => (step.label ? [[step.id, step.label]] : [])));
  labels.set(STARTUP_STEP_ID, `Starting ${events.product}`);

  const segments: EdlSegment[] = [];
  let outTime = 0;
  // Segments last whole frames, so the render matches the plan exactly and no rounding piles up.
  // A segment shorter than half a frame (a wait that finished at once) has nothing to show.
  const push = (segment: Omit<EdlSegment, 'outStart'>): void => {
    const frames = Math.round(segment.outDuration * VIDEO.fps);
    if (frames < 1) {
      return;
    }
    const outDuration = frames / VIDEO.fps;
    const hold = Math.max(0, segment.hold + outDuration - segment.outDuration);
    segments.push({ ...segment, hold: round(hold), outDuration: round(outDuration), outStart: round(outTime) });
    outTime += outDuration;
  };

  events.events.forEach((event, index) => {
    // Segments run back to back: the small gap before the next step belongs to this one.
    // Not after start-up: what follows it, up to the first step, is the sync marker.
    const srcIn = event.start;
    const srcOut = event.id === STARTUP_STEP_ID ? event.end : (events.events[index + 1]?.start ?? event.end);
    const clip = clips.get(event.id);

    if (event.type === 'show') {
      const segmentStart = outTime;
      const cue = Math.min(Math.max((event.cue ?? srcIn) - PLAN.cueGuard, srcIn), srcOut);
      // Speak after the click's result is on screen: a short pause after the change, if there is one.
      // Only what changes after the click itself counts: the cursor arriving can already light up
      // a hover state. A step that does not click starts on its transition (often the end of a
      // wait): pause from there.
      const changeFrom = event.click ?? cue;
      const change =
        event.cue === undefined
          ? undefined
          : changes.find(time => time > changeFrom && time <= Math.min(cue + PLAN.changeWindow, srcOut));
      let speakAfter = PLAN.pauseAfterChange;
      if (event.cue !== undefined) {
        speakAfter =
          change === undefined ? PLAN.afterCue : Math.max(PLAN.minAfterCue, change - cue + PLAN.pauseAfterChange);
      }
      let pieces = trimFreezes(srcIn, srcOut, freezes);
      if (pieces.length === 0) {
        pieces = [[srcIn, Math.max(srcOut, srcIn + MIN_PIECE)]];
      }
      const { before, after } = splitAtCue(pieces, cue);
      const spokenBefore = clip?.before?.duration ?? 0;
      const spokenAfter = clip?.after?.duration ?? 0;

      // Hold the frame just before the click while the words before the cue play.
      const preHold =
        spokenBefore > 0 ? Math.max(0, PLAN.narrationLead + spokenBefore + PLAN.beforeCue - sum(before)) : 0;
      // Hold the step's last frame while the words after the cue finish.
      const hold = spokenAfter > 0 ? Math.max(0, speakAfter + spokenAfter + PLAN.narrationTail - sum(after)) : 0;
      const cueAt = segmentStart + sum(before) + preHold;

      const parts: NarrationPart[] = [];
      if (clip?.before) {
        parts.push({
          ...clip.before,
          start: round(cueAt - PLAN.beforeCue - clip.before.duration),
          position: subtitlePosition(event.cursorAtCue),
        });
      }
      if (clip?.after) {
        parts.push({
          ...clip.after,
          start: round(cueAt + speakAfter),
          position: subtitlePosition(event.cursorAtEnd ?? event.cursorAtCue),
        });
      }

      const all = [...before, ...after];
      all.forEach(([a, b], pieceIndex) => {
        const isLastBefore = pieceIndex === before.length - 1;
        const isFirstAfter = pieceIndex === before.length;
        const isLast = pieceIndex === all.length - 1;
        // With nothing before the cue, the held frame is the step's first one.
        const piecePreHold = isFirstAfter && before.length === 0 ? preHold : 0;
        const pieceHold = (isLastBefore ? preHold : 0) + (isLast ? hold : 0);
        push({
          id: pieceIndex === 0 ? event.id : `${event.id}#${pieceIndex}`,
          kind: 'show',
          srcIn: round(a),
          srcOut: round(b),
          speed: 1,
          preHold: round(piecePreHold),
          hold: round(pieceHold),
          outDuration: round(b - a + piecePreHold + pieceHold),
          narration: pieceIndex === 0 && clip ? { text: clip.text, parts } : undefined,
          cueAt: pieceIndex === 0 ? round(cueAt) : undefined,
          changeAt: pieceIndex === 0 && change !== undefined ? round(cueAt + change - cue) : undefined,
        });
      });
      return;
    }

    // Narration over a wait is one clip, spoken from the start of the squeezed wait.
    const spoken = clip?.after ?? clip?.before;
    const needed = spoken ? PLAN.narrationLead + spoken.duration + PLAN.narrationTail : 0;
    const duration = srcOut - srcIn;
    const desired = Math.max(Math.min(duration, PLAN.maxWaitSeconds), needed);
    let speed = Math.max(1, duration / desired);
    let start = srcIn;
    let label = labels.get(event.id);
    if (speed > PLAN.maxSpeed) {
      // Too long even at full speed: cut to the last stretch, which shows the wait finishing.
      speed = PLAN.maxSpeed;
      start = srcOut - desired * PLAN.maxSpeed;
      label = label ? `${label} · ${formatSeconds(duration)}, sped up` : undefined;
    } else if (speed > 1.5) {
      label = label ? `${label} · ${Math.round(speed)}× speed` : undefined;
    } else {
      label = undefined;
    }
    const played = (srcOut - start) / speed;
    const hold = Math.max(0, desired - played);
    push({
      id: event.id,
      kind: 'wait',
      srcIn: round(start),
      srcOut: round(srcOut),
      speed: round(speed),
      preHold: 0,
      hold: round(hold),
      outDuration: round(played + hold),
      label,
      narration:
        clip && spoken
          ? { text: clip.text, parts: [{ ...spoken, start: round(outTime + PLAN.narrationLead), position: 'bottom' }] }
          : undefined,
    });
  });

  const last = segments.at(-1);
  if (last) {
    // finalHold is a whole number of frames, so the segment stays frame-aligned.
    last.hold = round(last.hold + PLAN.finalHold);
    last.outDuration = round(last.outDuration + PLAN.finalHold);
    outTime += PLAN.finalHold;
  }
  push({
    id: 'endcard',
    kind: 'endcard',
    srcIn: 0,
    srcOut: 0,
    speed: 1,
    preHold: 0,
    hold: 0,
    outDuration: PLAN.endCardSeconds,
  });

  return {
    demo: demo.name,
    title: demo.title,
    product: events.product,
    appVersion: events.appVersion,
    targetSeconds: demo.targetSeconds,
    totalSeconds: round(outTime),
    segments,
  };
}

export async function planDemo(demo: Demo): Promise<EdlFile> {
  const dir = outDir(demo.name);
  const events = await readJson<EventsFile>(join(dir, 'events.json'));
  const voice = await readJson<VoiceFile>(join(dir, 'voice.json'));
  const video = join(dir, events.video);
  const edl = buildEdl(demo, events, voice, await detectFreezes(video), await detectChanges(video));
  await writeJson(join(dir, 'edl.json'), edl);

  const raw = events.events.at(-1)?.end ?? 0;
  const target = edl.targetSeconds === undefined ? '' : ` (target ${edl.targetSeconds}s)`;
  console.log(`[${demo.name}] plan: ${raw.toFixed(1)}s raw -> ${edl.totalSeconds.toFixed(1)}s${target}`);
  for (const segment of edl.segments) {
    console.log(
      `  ${segment.outStart.toFixed(2).padStart(6)}s  ${segment.kind.padEnd(7)} ${segment.id.padEnd(22)} ${segment.outDuration.toFixed(2)}s` +
        (segment.speed > 1 ? `  ${segment.speed}x` : '') +
        (segment.preHold > 0 ? `  pre-hold ${segment.preHold.toFixed(2)}s` : '') +
        (segment.hold > 0 ? `  hold ${segment.hold.toFixed(2)}s` : '') +
        (segment.cueAt === undefined ? '' : `  cue at ${segment.cueAt.toFixed(2)}s`) +
        (segment.changeAt === undefined ? '' : `, screen changes at ${segment.changeAt.toFixed(2)}s`),
    );
  }
  return edl;
}

function round(value: number): number {
  return Math.round(value * 1000) / 1000;
}
