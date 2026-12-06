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

// Playwright recordings show no mouse pointer. This draws one in the page that follows
// the synthetic mouse events Playwright sends, with a ripple on each click.

export function installFakeCursor(): void {
  const ID = '__demo_cursor__';
  if (document.getElementById(ID)) {
    return;
  }
  const cursor = document.createElement('div');
  cursor.id = ID;
  cursor.innerHTML =
    '<svg width="28" height="28" viewBox="0 0 28 28"><path d="M4 2 L4 22 L9.5 17 L13 25 L16.5 23.5 L13 15.5 L20.5 15.5 Z" fill="#fff" stroke="#111" stroke-width="1.6" stroke-linejoin="round"/></svg>';
  Object.assign(cursor.style, {
    position: 'fixed',
    left: '0px',
    top: '0px',
    width: '28px',
    height: '28px',
    pointerEvents: 'none',
    zIndex: '2147483647',
    transform: 'translate(-4px, -2px)',
    filter: 'drop-shadow(0 1px 2px rgba(0,0,0,.45))',
    display: 'none',
  });
  document.documentElement.appendChild(cursor);

  document.addEventListener(
    'mousemove',
    event => {
      cursor.style.display = 'block';
      cursor.style.left = `${event.clientX}px`;
      cursor.style.top = `${event.clientY}px`;
    },
    true,
  );

  document.addEventListener(
    'mousedown',
    event => {
      const ripple = document.createElement('div');
      Object.assign(ripple.style, {
        position: 'fixed',
        left: `${event.clientX - 18}px`,
        top: `${event.clientY - 18}px`,
        width: '36px',
        height: '36px',
        borderRadius: '50%',
        border: '3px solid rgba(250, 204, 21, .95)',
        background: 'rgba(250, 204, 21, .25)',
        pointerEvents: 'none',
        zIndex: '2147483646',
        transition: 'transform .45s ease-out, opacity .45s ease-out',
        transform: 'scale(.4)',
        opacity: '1',
      });
      document.documentElement.appendChild(ripple);
      requestAnimationFrame(() => {
        ripple.style.transform = 'scale(1.6)';
        ripple.style.opacity = '0';
      });
      setTimeout(() => ripple.remove(), 600);
    },
    true,
  );
}
