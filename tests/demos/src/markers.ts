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

// The sync marker: a small magenta square flashed in the bottom-right corner after start-up
// and after the last step. The recorder notes when each was painted; the studio's sync stage
// finds them in the video and maps every step time onto it (studio/src/sync.ts).

export const SYNC_MARKER_MS = 400;

/** Runs in the page: show the marker, resolve with the clock time of the first frame that paints it. */
export function showSyncMarker(): Promise<number> {
  return new Promise(resolve => {
    const marker = document.createElement('div');
    marker.id = '__demo_sync__';
    Object.assign(marker.style, {
      position: 'fixed',
      right: '0px',
      bottom: '0px',
      width: '14px',
      height: '14px',
      background: '#ff00ff',
      zIndex: '2147483647',
      pointerEvents: 'none',
    });
    document.documentElement.appendChild(marker);
    requestAnimationFrame(() => requestAnimationFrame(() => resolve(Date.now())));
  });
}

export function hideSyncMarker(): void {
  document.getElementById('__demo_sync__')?.remove();
}
