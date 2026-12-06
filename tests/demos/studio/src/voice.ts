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

// Stage 2, voice. WAVs with Kokoro, offline on the CPU: one per line, or two when the line has
// a `|` (the words before the step's action and the words after it). Clips are cached by a hash
// of the spoken text, voice and model, so unchanged words are never regenerated.
//
// Kokoro is loaded only when a clip has to be generated. It ships in the studio's container
// image and is not a dependency of the repository: a script with `voice: none` needs none of it.

import { createHash } from 'node:crypto';
import { existsSync } from 'node:fs';
import { mkdir, readFile, writeFile } from 'node:fs/promises';
import { join } from 'node:path';

import {
  CACHE_DIR,
  type Demo,
  outDir,
  probeDuration,
  PRONUNCIATIONS_FILE,
  type VoiceFile,
  type VoicePart,
  writeJson,
} from './project.ts';
import { displayText, NO_VOICE, splitAtCue } from './script.ts';

const MODEL_ID = 'onnx-community/Kokoro-82M-v1.0-ONNX';
const DTYPE = 'q8';
/** Not a literal in the import below, so nothing resolves it until a clip is generated. */
const KOKORO_MODULE = 'kokoro-js';
/** Clips sit in this folder of the cache; voice.json names them relative to the cache. */
const VOICE_FOLDER = 'voice';

/** Speaking pace used to time a silent demo's subtitles, measured on Kokoro's af_heart voice. */
export const WORDS_PER_SECOND = 2.5;
const SILENT_LEAD_SECONDS = 0.3;

interface Speaker {
  voices: Record<string, unknown>;
  generate(text: string, options: { voice: string }): Promise<{ toWav(): ArrayBuffer }>;
}

interface KokoroModule {
  KokoroTTS: { from_pretrained(model: string, options: { dtype: string; device: string }): Promise<Speaker> };
}

function isKokoroModule(value: unknown): value is KokoroModule {
  if (typeof value !== 'object' || value === null || !('KokoroTTS' in value)) {
    return false;
  }
  const tts = value.KokoroTTS;
  return typeof tts === 'function' && 'from_pretrained' in tts && typeof tts.from_pretrained === 'function';
}

async function loadSpeaker(): Promise<Speaker> {
  let loaded: unknown;
  try {
    loaded = await import(KOKORO_MODULE);
  } catch (error: unknown) {
    throw new Error(
      `The voice needs ${KOKORO_MODULE}, which is not installed here. Run the studio in its container (the default), ` +
        `run "npm ci" in tests/demos/studio to use it without one, or set "voice: ${NO_VOICE}" in the script for a silent video.`,
      { cause: error },
    );
  }
  if (!isKokoroModule(loaded)) {
    throw new Error(`${KOKORO_MODULE} does not export KokoroTTS.from_pretrained`);
  }
  console.log(`loading Kokoro (${MODEL_ID}, ${DTYPE})`);
  return loaded.KokoroTTS.from_pretrained(MODEL_ID, { dtype: DTYPE, device: 'cpu' });
}

/** Respell product terms the phonemizer gets wrong. Keys match whole words, case-insensitively. */
export async function loadPronunciations(): Promise<Record<string, string>> {
  if (!existsSync(PRONUNCIATIONS_FILE)) {
    return {};
  }
  const parsed: unknown = JSON.parse(await readFile(PRONUNCIATIONS_FILE, 'utf-8'));
  if (typeof parsed !== 'object' || parsed === null) {
    throw new Error(`${PRONUNCIATIONS_FILE} must be an object of word to spoken form`);
  }
  return Object.fromEntries(
    Object.entries(parsed).filter(
      (entry): entry is [string, string] => !entry[0].startsWith('_') && typeof entry[1] === 'string',
    ),
  );
}

export function applyPronunciations(text: string, dictionary: Record<string, string>): string {
  let spoken = text;
  for (const [word, replacement] of Object.entries(dictionary)) {
    const escaped = word.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    spoken = spoken.replace(new RegExp(`\\b${escaped}\\b`, 'gi'), replacement);
  }
  return spoken;
}

/** How long a line takes to read aloud, for a demo with no voice. */
export function estimateSeconds(text: string): number {
  const words = text.split(/\s+/).filter(Boolean).length;
  return Math.round((SILENT_LEAD_SECONDS + words / WORDS_PER_SECOND) * 1000) / 1000;
}

export async function voiceDemo(demo: Demo): Promise<VoiceFile> {
  const silent = demo.voice === NO_VOICE;
  const dictionary = silent ? {} : await loadPronunciations();
  const cacheDir = join(CACHE_DIR, VOICE_FOLDER);
  await mkdir(cacheDir, { recursive: true });

  let speaker: Speaker | undefined;
  const speak = async (text: string, label: string): Promise<VoicePart> => {
    if (silent) {
      return { text, duration: estimateSeconds(text) };
    }
    const spoken = applyPronunciations(text, dictionary);
    const key = createHash('sha256')
      .update(JSON.stringify({ model: MODEL_ID, dtype: DTYPE, voice: demo.voice, spoken }))
      .digest('hex')
      .slice(0, 20);
    const file = join(VOICE_FOLDER, `${key}.wav`);
    const path = join(CACHE_DIR, file);
    if (existsSync(path)) {
      console.log(`[${demo.name}] voice ${label}: cached`);
    } else {
      speaker ??= await loadSpeaker();
      if (!Object.hasOwn(speaker.voices, demo.voice)) {
        throw new Error(
          `Unknown Kokoro voice "${demo.voice}". Known voices: ${Object.keys(speaker.voices).join(', ')}, or ${NO_VOICE}`,
        );
      }
      const started = Date.now();
      const audio = await speaker.generate(spoken, { voice: demo.voice });
      await writeFile(path, Buffer.from(audio.toWav()));
      console.log(`[${demo.name}] voice ${label}: generated in ${((Date.now() - started) / 1000).toFixed(1)}s`);
    }
    return { text, file, duration: await probeDuration(path) };
  };

  const clips: VoiceFile['clips'] = [];
  for (const step of demo.steps) {
    if (!step.say) {
      continue;
    }
    const { before, after } = splitAtCue(step.say);
    clips.push({
      id: step.id,
      text: displayText(step.say),
      before: before ? await speak(before, `${step.id} (before the action)`) : undefined,
      after: after ? await speak(after, step.id) : undefined,
    });
  }

  const result: VoiceFile = { voice: demo.voice, clips };
  await writeJson(join(outDir(demo.name), 'voice.json'), result);
  if (silent) {
    console.log(`[${demo.name}] voice: none, ${clips.length} lines timed at ${WORDS_PER_SECOND} words a second`);
  }
  return result;
}
