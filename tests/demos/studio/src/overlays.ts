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

// Text on the video (speed-up labels, burned-in subtitles, the end card) is drawn by
// headless Chromium into 1920x1080 PNGs and composited with ffmpeg's overlay filter.
// Many ffmpeg builds (Homebrew's among them) have no drawtext or libass; this works with any.

import { chromium, type Page } from 'playwright';

import { type SubtitlePosition, VIDEO } from './project.ts';

const FONT = `'Inter', 'Red Hat Text', system-ui, -apple-system, 'Segoe UI', Roboto, 'Noto Sans', 'DejaVu Sans', sans-serif`;

function escapeHtml(text: string): string {
  return text.replace(/[&<>"']/g, char => `&#${char.charCodeAt(0)};`);
}

function frame(body: string, background = 'transparent'): string {
  return `<!DOCTYPE html><html><head><style>
    html, body { margin: 0; width: ${VIDEO.width}px; height: ${VIDEO.height}px; background: ${background}; overflow: hidden; }
    body { font-family: ${FONT}; -webkit-font-smoothing: antialiased; }
  </style></head><body>${body}</body></html>`;
}

export function subtitleHtml(lines: string[], position: SubtitlePosition = 'bottom'): string {
  return frame(`<div style="position:absolute; left:0; right:0; ${position}:64px; display:flex; justify-content:center;">
    <div style="max-width:1500px; padding:12px 28px; border-radius:12px; background:rgba(9,9,11,.78); color:#fff;
      font-size:46px; font-weight:500; line-height:1.32; text-align:center;">
      ${lines.map(escapeHtml).join('<br>')}
    </div></div>`);
}

export function labelHtml(text: string): string {
  const icon = `<svg width="40" height="28" viewBox="0 0 40 28"><path d="M2 2 L18 14 L2 26 Z M20 2 L36 14 L20 26 Z" fill="#facc15"/></svg>`;
  return frame(`<div style="position:absolute; top:40px; left:0; right:0; display:flex; justify-content:center;">
    <div style="display:flex; align-items:center; gap:16px; padding:14px 30px; border-radius:999px;
      background:rgba(9,9,11,.82); color:#fff; font-size:36px; font-weight:600; box-shadow:0 6px 24px rgba(0,0,0,.35);">
      ${icon}<span>${escapeHtml(text)}</span>
    </div></div>`);
}

export function endCardHtml(title: string, product: string, appVersion: string): string {
  return frame(
    `<div style="height:100%; display:flex; flex-direction:column; align-items:center; justify-content:center; gap:28px; color:#fff;">
      <div style="font-size:84px; font-weight:700; letter-spacing:-1px; text-align:center; max-width:1600px;">${escapeHtml(title)}</div>
      <div style="font-size:40px; color:#c4b5fd;">${escapeHtml(product)} ${escapeHtml(appVersion)}</div>
    </div>`,
    'radial-gradient(circle at 30% 20%, #4c1d95 0%, #18181b 60%)',
  );
}

export class OverlayRenderer {
  private page: Page | undefined;
  private close: (() => Promise<void>) | undefined;

  async init(): Promise<void> {
    const browser = await chromium.launch();
    this.close = (): Promise<void> => browser.close();
    this.page = await browser.newPage({ viewport: { width: VIDEO.width, height: VIDEO.height }, deviceScaleFactor: 1 });
  }

  async render(html: string, path: string): Promise<void> {
    if (!this.page) {
      throw new Error('OverlayRenderer.init() must run before render()');
    }
    await this.page.setContent(html);
    await this.page.screenshot({ path, omitBackground: true });
  }

  async dispose(): Promise<void> {
    await this.close?.();
  }
}
