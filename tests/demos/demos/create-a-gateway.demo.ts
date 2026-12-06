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

import type { DemoContext } from '../src/define.ts';
import { defineDemo, show, wait } from '../src/define.ts';

// Create a local gateway: what the driver, bind address and port mean, and the checks Kaiden
// makes so gateways never share a name or a port. This file holds the actions; the words are in
// the script, create-a-gateway.md.

const GATEWAY_NAME = 'team-gateway';
const SECOND_GATEWAY_NAME = 'second-gateway';
const GATEWAY_PORT = 17675;
const STEP_TIMEOUT = 300_000;
// How long the open driver list rests on each option, so viewers can read it under the line.
const OPTION_PAUSE_MS = 1_800;

/** Enter a whole port at once: typing it digit by digit flashes the range error for 1, 17, 176... */
async function enterPort(ctx: DemoContext, port: string): Promise<void> {
  await ctx.click(ctx.gatewaysPage.portInput);
  await ctx.gatewaysPage.portInput.fill(port);
}

/** The port kaiden-local listens on: the first free one from 29670, so read it from the page. */
async function kaidenLocalPort(ctx: DemoContext): Promise<string> {
  const text = await ctx.gatewaysPage.activeGateway.innerText();
  const port = /127\.0\.0\.1:(\d+)/.exec(text)?.[1];
  if (!port) {
    throw new Error(`No 127.0.0.1 endpoint in the active gateway: ${text}`);
  }
  return port;
}

export default defineDemo({
  name: 'create-a-gateway',
  requires: [
    {
      check: `! lsof -nP -iTCP:${GATEWAY_PORT} -sTCP:LISTEN`,
      hint: `Port ${GATEWAY_PORT} is in use on this machine: stop what listens on it`,
    },
  ],
  steps: [
    show('open-settings', async ctx => {
      await ctx.click(ctx.navigationBar.settingsLink);
      await ctx.settingsPage.waitForLoad();
    }),
    show('open-gateways', async ctx => {
      await ctx.click(ctx.settingsPage.gatewaysTab);
      await ctx.gatewaysPage.waitForLoad();
    }),
    wait('local-ready', async ctx => {
      await ctx.expect(ctx.gatewaysPage.activeGateway).toContainText('Connected', { timeout: STEP_TIMEOUT });
    }),
    show('local-gateway', async ctx => {
      const port = await kaidenLocalPort(ctx);
      await ctx.hover(ctx.gatewaysPage.activeGateway.getByText(`127.0.0.1:${port}`));
    }),
    show('open-create', async ctx => {
      await ctx.click(ctx.gatewaysPage.createButton);
      await ctx.expect(ctx.gatewaysPage.createDialog).toBeVisible();
    }),
    show('driver', async ctx => {
      const gateways = ctx.gatewaysPage;
      await ctx.click(gateways.driverDropdown);
      for (const option of ['VM', 'Podman', 'Docker']) {
        await ctx.hover(gateways.getDriverOption(option));
        await ctx.pause(OPTION_PAUSE_MS);
      }
      await ctx.click(gateways.getDriverOption('VM'));
      await ctx.expect(gateways.driverDropdown).toContainText('VM');
    }),
    show('name-reserved', async ctx => {
      await ctx.type(ctx.gatewaysPage.nameInput, 'kaiden-local');
      await ctx.expect(ctx.gatewaysPage.getDialogError('is reserved by Kaiden')).toBeVisible();
    }),
    show('name', async ctx => {
      await ctx.type(ctx.gatewaysPage.nameInput, GATEWAY_NAME);
      await ctx.expect(ctx.gatewaysPage.getDialogError('is reserved by Kaiden')).toBeHidden();
    }),
    show('bind-address', async ctx => {
      await ctx.hover(ctx.gatewaysPage.bindAddressInput);
      await ctx.expect(ctx.gatewaysPage.bindAddressInput).toBeDisabled();
    }),
    show('port-range', async ctx => {
      await ctx.type(ctx.gatewaysPage.portInput, '80');
      await ctx.expect(ctx.gatewaysPage.getDialogError('Enter a port between 1024 and 65535')).toBeVisible();
    }),
    show('port-in-use', async ctx => {
      const port = await kaidenLocalPort(ctx);
      await enterPort(ctx, port);
      await ctx.expect(ctx.gatewaysPage.getDialogError(`Port ${port} is already in use`)).toBeVisible();
      await ctx.expect(ctx.gatewaysPage.dialogCreateButton).toBeDisabled();
    }),
    show('port-free', async ctx => {
      await enterPort(ctx, String(GATEWAY_PORT));
      await ctx.expect(ctx.gatewaysPage.dialogCreateButton).toBeEnabled();
      await ctx.hover(ctx.gatewaysPage.dialogCreateButton);
    }),
    show('create', async ctx => {
      await ctx.click(ctx.gatewaysPage.dialogCreateButton);
    }),
    wait('starting', async ctx => {
      await ctx.expect(ctx.gatewaysPage.createDialog).toBeHidden({ timeout: STEP_TIMEOUT });
      await ctx.expect(ctx.gatewaysPage.getGateway(GATEWAY_NAME)).toContainText('Connected', { timeout: STEP_TIMEOUT });
    }),
    show('created', async ctx => {
      await ctx.hover(ctx.gatewaysPage.getGateway(GATEWAY_NAME).getByText(`127.0.0.1:${GATEWAY_PORT}`));
    }),
    show('stop', async ctx => {
      await ctx.click(ctx.gatewaysPage.getStopButton(GATEWAY_NAME));
      await ctx.expect(ctx.gatewaysPage.getGateway(GATEWAY_NAME)).toContainText('Disconnected', {
        timeout: STEP_TIMEOUT,
      });
    }),
    show('reopen', async ctx => {
      await ctx.click(ctx.gatewaysPage.createButton);
      await ctx.expect(ctx.gatewaysPage.createDialog).toBeVisible();
    }),
    show('name-taken', async ctx => {
      await ctx.type(ctx.gatewaysPage.nameInput, GATEWAY_NAME);
      await ctx.expect(ctx.gatewaysPage.getDialogError('A gateway with this name already exists')).toBeVisible();
    }),
    show('port-reserved', async ctx => {
      const gateways = ctx.gatewaysPage;
      await ctx.type(gateways.nameInput, SECOND_GATEWAY_NAME);
      await enterPort(ctx, String(GATEWAY_PORT));
      await ctx.expect(gateways.dialogCreateButton).toBeEnabled();
    }),
    show('create-refused', async ctx => {
      await ctx.click(ctx.gatewaysPage.dialogCreateButton);
      await ctx
        .expect(
          ctx.gatewaysPage.getDialogError(`Port ${GATEWAY_PORT} is already assigned to gateway "${GATEWAY_NAME}"`),
        )
        .toBeVisible({ timeout: STEP_TIMEOUT });
    }),
  ],
});
