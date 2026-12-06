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

// Runs the studio (everything after recording). By default in its container image, which holds
// ffmpeg, the voice model and a browser for the overlays, so the repository needs none of them.
// With --local it runs on this machine instead: ffmpeg on the PATH and `npm ci` in studio/.

import { existsSync } from 'node:fs';
import { mkdir } from 'node:fs/promises';
import { join } from 'node:path';

import { CACHE_DIR, DEMOS_DIR, OUT_ROOT, PRONUNCIATIONS_FILE, run } from '../studio/src/project.ts';
import { STUDIO_ROOT } from './demo.ts';

/** An image named localhost/... is built from studio/ when missing; any other name is pulled. */
const DEFAULT_IMAGE = 'localhost/demo-studio:latest';

export interface StudioOptions {
  /** Run on this machine instead of in the container. */
  local: boolean;
}

function engine(): string {
  return process.env.CONTAINER_ENGINE ?? 'podman';
}

function image(): string {
  return process.env.DEMO_STUDIO_IMAGE ?? DEFAULT_IMAGE;
}

/** Build the studio image from studio/. Its context is that folder alone: no application code goes in. */
export async function buildStudioImage(): Promise<void> {
  console.log(`Building ${image()} from ${STUDIO_ROOT} (a few minutes the first time)`);
  await run(engine(), ['build', '-t', image(), '-f', join(STUDIO_ROOT, 'Containerfile'), STUDIO_ROOT], {
    inherit: true,
  });
}

async function ensureImage(): Promise<void> {
  const found = await run(engine(), ['image', 'inspect', image()], { allowFailure: true });
  if (found.code === 0) {
    return;
  }
  if (image().startsWith('localhost/')) {
    await buildStudioImage();
  } else {
    console.log(`Pulling ${image()}`);
    await run(engine(), ['pull', image()], { inherit: true });
  }
}

/** Run a studio command and return its exit code. */
export async function runStudio(args: string[], options: StudioOptions): Promise<number> {
  await mkdir(OUT_ROOT, { recursive: true });
  await mkdir(CACHE_DIR, { recursive: true });
  if (options.local) {
    const result = await run(process.execPath, [join(STUDIO_ROOT, 'src', 'cli.ts'), ...args], {
      inherit: true,
      allowFailure: true,
    });
    return result.code;
  }

  await ensureImage();
  const mounts = [
    // The checkout's studio code runs, not the copy in the image: the image supplies the tools.
    `${join(STUDIO_ROOT, 'src')}:/studio/src:ro`,
    `${DEMOS_DIR}:/work/demos`,
    `${OUT_ROOT}:/work/out`,
    `${CACHE_DIR}:/work/cache`,
  ];
  if (existsSync(PRONUNCIATIONS_FILE)) {
    mounts.push(`${PRONUNCIATIONS_FILE}:/work/pronunciations.json:ro`);
  }
  const result = await run(
    engine(),
    [
      'run',
      '--rm',
      // The overlay browser needs more shared memory than the 64 MB default.
      '--shm-size=1g',
      // Lets the container read and write the mounted folders on hosts with SELinux.
      '--security-opt',
      'label=disable',
      ...mounts.flatMap(mount => ['-v', mount]),
      image(),
      ...args,
    ],
    { inherit: true, allowFailure: true },
  );
  return result.code;
}
