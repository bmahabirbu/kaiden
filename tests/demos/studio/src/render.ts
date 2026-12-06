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

// Stage 5, render. One ffmpeg run cuts, speeds up and holds each segment, concatenates them
// with the end card, lays the overlays and the narration on top, and encodes H.264 + AAC.

import { copyFile, mkdir, rm } from 'node:fs/promises';
import { join } from 'node:path';

import { endCardHtml, labelHtml, OverlayRenderer, subtitleHtml } from './overlays.ts';
import { CACHE_DIR, type EdlFile, type EventsFile, outDir, readJson, run, type SubtitleCue, VIDEO } from './project.ts';

/** Narration is levelled to this loudness (EBU R 128), the usual level for speech played online. */
export const LOUDNESS = 'loudnorm=I=-16:TP=-1.5:LRA=11';

export interface RenderOptions {
  /** Draw the subtitles into the picture as well as writing the .srt. Defaults to true. */
  burnSubtitles?: boolean;
}

/** File names in the demo's output folder. */
export interface RenderResult {
  video: string;
  srt: string;
  thumbnail: string;
}

export interface Overlay {
  file: string;
  start: number;
  end: number;
}

/** The video's file name, without its extension. */
export function videoBaseName(edl: Pick<EdlFile, 'demo' | 'appVersion'>): string {
  return `${edl.demo}-v${edl.appVersion}`;
}

/** Segments are planned in whole frames; this turns a planned duration back into its frame count. */
function frameCount(seconds: number): number {
  return Math.max(1, Math.round(seconds * VIDEO.fps));
}

/**
 * Build the ffmpeg arguments. Inputs: one trimmed input per segment, the end card, the overlays,
 * the narration clips (`narrationFiles` maps each clip's name in the plan to its path).
 */
export function buildFfmpegArgs(
  edl: EdlFile,
  raw: string,
  endCard: string,
  overlays: Overlay[],
  output: string,
  narrationFiles: (file: string) => string = file => file,
): string[] {
  const inputs: string[] = [];
  const filters: string[] = [];
  const videoLabels: string[] = [];
  let index = 0;

  for (const segment of edl.segments) {
    if (segment.kind === 'endcard') {
      inputs.push('-loop', '1', '-framerate', String(VIDEO.fps), '-t', String(segment.outDuration), '-i', endCard);
      filters.push(
        `[${index}:v]fps=${VIDEO.fps},scale=${VIDEO.width}:${VIDEO.height},setsar=1,format=yuv420p,trim=end_frame=${frameCount(segment.outDuration)}[v${index}]`,
      );
    } else {
      inputs.push('-ss', String(segment.srcIn), '-to', String(segment.srcOut), '-i', raw);
      // Pad a little past the planned length, then cut to its frame count, so every segment lasts exactly as planned.
      filters.push(
        `[${index}:v]setpts=(PTS-STARTPTS)/${segment.speed},fps=${VIDEO.fps},` +
          `scale=${VIDEO.width}:${VIDEO.height}:force_original_aspect_ratio=decrease:flags=lanczos,` +
          `pad=${VIDEO.width}:${VIDEO.height}:(ow-iw)/2:(oh-ih)/2:color=black,setsar=1,format=yuv420p,` +
          `tpad=start_mode=clone:start_duration=${segment.preHold.toFixed(3)}:stop_mode=clone:stop_duration=${(segment.hold + 0.2).toFixed(3)},` +
          `trim=end_frame=${frameCount(segment.outDuration)},setpts=PTS-STARTPTS[v${index}]`,
      );
    }
    videoLabels.push(`[v${index}]`);
    index++;
  }
  filters.push(`${videoLabels.join('')}concat=n=${videoLabels.length}:v=1:a=0[vcat]`);

  let current = 'vcat';
  overlays.forEach((overlay, i) => {
    inputs.push('-i', overlay.file);
    const next = i === overlays.length - 1 ? 'vout' : `o${i}`;
    filters.push(
      `[${current}][${index}:v]overlay=0:0:enable='between(t,${overlay.start.toFixed(3)},${overlay.end.toFixed(3)})'[${next}]`,
    );
    current = next;
    index++;
  });
  if (overlays.length === 0) {
    filters.push('[vcat]null[vout]');
  }

  // A silent demo (voice: none) has lines with no clip: they are subtitles only.
  const audioLabels: string[] = [];
  for (const segment of edl.segments) {
    for (const part of segment.narration?.parts ?? []) {
      if (!part.file) {
        continue;
      }
      inputs.push('-i', narrationFiles(part.file));
      const delay = Math.round(part.start * 1000);
      filters.push(`[${index}:a]aformat=sample_rates=48000:channel_layouts=mono,adelay=${delay}:all=1[a${index}]`);
      audioLabels.push(`[a${index}]`);
      index++;
    }
  }
  if (audioLabels.length === 0) {
    inputs.push('-f', 'lavfi', '-i', 'anullsrc=r=48000:cl=mono');
    filters.push(`[${index}:a]atrim=duration=${edl.totalSeconds}[aout]`);
  } else {
    const mixed =
      audioLabels.length > 1
        ? `${audioLabels.join('')}amix=inputs=${audioLabels.length}:normalize=0:dropout_transition=0`
        : `${audioLabels[0]}anull`;
    filters.push(`${mixed},${LOUDNESS},aresample=48000,apad,atrim=duration=${edl.totalSeconds}[aout]`);
  }

  return [
    '-hide_banner',
    '-y',
    ...inputs,
    '-filter_complex',
    filters.join(';\n'),
    '-map',
    '[vout]',
    '-map',
    '[aout]',
    '-c:v',
    'libx264',
    '-preset',
    'veryfast',
    '-crf',
    '20',
    '-pix_fmt',
    'yuv420p',
    '-r',
    String(VIDEO.fps),
    '-c:a',
    'aac',
    '-b:a',
    '160k',
    '-ac',
    '2',
    '-t',
    String(edl.totalSeconds),
    '-movflags',
    '+faststart',
    output,
  ];
}

export async function renderDemo(name: string, options: RenderOptions = {}): Promise<RenderResult> {
  const dir = outDir(name);
  const edl = await readJson<EdlFile>(join(dir, 'edl.json'));
  const events = await readJson<EventsFile>(join(dir, 'events.json'));
  const cues = await readJson<SubtitleCue[]>(join(dir, 'cues.json'));
  const overlayDir = join(dir, 'overlays');
  await rm(overlayDir, { recursive: true, force: true });
  await mkdir(overlayDir, { recursive: true });

  const overlays: Overlay[] = [];
  const endCard = join(overlayDir, 'endcard.png');
  const renderer = new OverlayRenderer();
  await renderer.init();
  try {
    await renderer.render(endCardHtml(edl.title, edl.product, edl.appVersion), endCard);
    for (const segment of edl.segments) {
      if (segment.label) {
        const file = join(overlayDir, `label-${segment.id}.png`);
        await renderer.render(labelHtml(segment.label), file);
        overlays.push({ file, start: segment.outStart, end: segment.outStart + segment.outDuration });
      }
    }
    if (options.burnSubtitles ?? true) {
      for (const [i, cue] of cues.entries()) {
        const file = join(overlayDir, `cue-${String(i).padStart(3, '0')}.png`);
        await renderer.render(subtitleHtml(cue.lines, cue.position), file);
        overlays.push({ file, start: cue.start, end: cue.end });
      }
    }
  } finally {
    await renderer.dispose();
  }

  const base = videoBaseName(edl);
  const result: RenderResult = { video: `${base}.mp4`, srt: `${base}.srt`, thumbnail: 'thumb.png' };

  const started = Date.now();
  await run(
    'ffmpeg',
    buildFfmpegArgs(edl, join(dir, events.video), endCard, overlays, join(dir, result.video), file =>
      join(CACHE_DIR, file),
    ),
  );
  await copyFile(join(dir, 'subtitles.srt'), join(dir, result.srt));

  // Thumbnail from the middle of the longest show segment: the most representative screen.
  const longest = edl.segments
    .filter(segment => segment.kind === 'show')
    .toSorted((a, b) => b.outDuration - a.outDuration)[0];
  const thumbAt = longest ? longest.outStart + longest.outDuration / 2 : 0;
  await run('ffmpeg', [
    '-hide_banner',
    '-y',
    '-ss',
    thumbAt.toFixed(3),
    '-i',
    join(dir, result.video),
    '-frames:v',
    '1',
    join(dir, result.thumbnail),
  ]);

  console.log(`[${name}] render: ${result.video} (${((Date.now() - started) / 1000).toFixed(1)}s)`);
  return result;
}
