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

import type { Locator } from '@playwright/test';

import type { DemoContext } from '../src/define.ts';
import { defineDemo, show, wait } from '../src/define.ts';

// Sandbox creation 101: create a basic agent sandbox (no skills, no MCP servers) and explain
// what each wizard step means. This file holds the actions; the words, title and length are in
// the script, sandbox-creation-101.md.
//
// Needs: a running Podman machine, and Ollama serving qwen2.5 (`ollama pull qwen2.5`).

const SANDBOX_NAME = 'hello-sandbox';
// A folder whose path shows no user name on screen. On macOS it must sit under /Users so the
// Podman machine can mount it.
const PROJECT_DIR =
  process.platform === 'darwin' ? '/Users/Shared/kaiden-demo/hello-web' : '/tmp/kaiden-demo/hello-web';
const MODEL = 'qwen2.5:latest';
const STEP_TIMEOUT = 600_000;

async function continueTo(ctx: DemoContext, step: string): Promise<void> {
  const wizard = ctx.agentSandboxCreatePage;
  await ctx.expect(wizard.continueButton).toBeEnabled({ timeout: STEP_TIMEOUT });
  await ctx.click(wizard.continueButton);
  await ctx.expect(wizard.wizardStepper.getByLabel(`${step} step`)).toHaveAttribute('aria-current', 'step');
}

/** The terminal on screen: the agent and shell terminals both stay in the page. */
function visibleTerminal(ctx: DemoContext): { screen: Locator; rows: Locator } {
  const tab = ctx.agentSandboxTerminalPage.tabContentRegion;
  return {
    screen: tab.locator('.xterm-screen').filter({ visible: true }),
    rows: tab.locator('.xterm-rows').filter({ visible: true }),
  };
}

export default defineDemo({
  name: 'sandbox-creation-101',
  requires: [
    { check: 'podman info', hint: 'Podman is not reachable: start its machine with "podman machine start"' },
    { check: `ollama show ${MODEL}`, hint: `Ollama must be running with the model pulled: "ollama pull ${MODEL}"` },
  ],
  setup: [
    `rm -rf ${PROJECT_DIR}`,
    `mkdir -p ${PROJECT_DIR}`,
    `printf '# Hello web\\n\\nA tiny static site.\\n' > ${PROJECT_DIR}/README.md`,
    `printf '<h1>Hello from Kaiden</h1>\\n' > ${PROJECT_DIR}/index.html`,
  ],
  steps: [
    show('open-sandboxes', async ctx => {
      await ctx.click(ctx.navigationBar.sandboxesLink);
      await ctx.agentSandboxesPage.waitForLoad();
    }),
    show('open-wizard', async ctx => {
      await ctx.click(ctx.agentSandboxesPage.createButton);
      await ctx.agentSandboxCreatePage.waitForLoad();
    }),
    show('name-and-folder', async ctx => {
      const wizard = ctx.agentSandboxCreatePage;
      await ctx.type(wizard.workingDirInput, PROJECT_DIR);
      await ctx.type(wizard.sessionNameInput, SANDBOX_NAME);
    }),
    wait('gateway', async ctx => {
      await ctx.expect(ctx.agentSandboxCreatePage.continueButton).toBeEnabled({ timeout: STEP_TIMEOUT });
    }),
    show('agent', async ctx => {
      await continueTo(ctx, 'Agent & Model');
      const card = ctx.agentSandboxCreatePage.getAgentCard('OpenCode');
      await ctx.click(card);
      await ctx.expect(card).toHaveAttribute('aria-selected', 'true');
    }),
    wait('catalog', async ctx => {
      await ctx.agentSandboxCreatePage.waitForModelCatalog(STEP_TIMEOUT);
    }),
    show('model', async ctx => {
      const wizard = ctx.agentSandboxCreatePage;
      await ctx.type(wizard.modelSearchInput, 'qwen');
      const row = wizard
        .getModelTableRows()
        .filter({ has: ctx.page.getByRole('cell', { name: 'Ollama', exact: true }) })
        .first();
      const radio = row.locator('input[name="modelSelection"]');
      await ctx.click(radio);
      await ctx.expect(radio).toBeChecked();
    }),
    show('tools', async ctx => {
      await continueTo(ctx, 'Tools & Secrets');
      await ctx.hover(ctx.agentSandboxCreatePage.toolsSummary);
    }),
    show('file-system', async ctx => {
      await continueTo(ctx, 'File System');
      await ctx.hover(ctx.agentSandboxCreatePage.getFileAccessOption('No host filesystem access'));
    }),
    show('network', async ctx => {
      await continueTo(ctx, 'Networking');
      await ctx.hover(ctx.agentSandboxCreatePage.getNetworkOption('Developer Preset'));
    }),
    show('start', async ctx => {
      await ctx.click(ctx.agentSandboxCreatePage.submitButton);
      await ctx.agentSandboxesPage.waitForLoad();
    }),
    wait('provision', async ctx => {
      await ctx.agentSandboxesPage.expectSandboxCreated(SANDBOX_NAME);
      await ctx.agentSandboxesPage.waitForSandboxStatus(SANDBOX_NAME, 'running', STEP_TIMEOUT);
    }),
    show('running', async ctx => {
      const row = await ctx.agentSandboxesPage.getRowLocatorByName(SANDBOX_NAME);
      await ctx.hover(row.getByText('Running', { exact: true }));
    }),
    show('open-terminal', async ctx => {
      const row = await ctx.agentSandboxesPage.getRowLocatorByName(SANDBOX_NAME);
      await ctx.click(row.getByText(SANDBOX_NAME));
      await ctx.click(ctx.page.getByRole('region', { name: 'header' }).getByRole('button', { name: 'Open Terminal' }));
    }),
    wait('agent-ready', async ctx => {
      await ctx.agentSandboxTerminalPage.waitForTerminalContent(/Ask anything/i, STEP_TIMEOUT);
    }),
    show('prompt', async ctx => {
      const input = await ctx.agentSandboxTerminalPage.focusTerminalInput();
      await input.pressSequentially('In one sentence, what can you help me with?', { delay: 45 });
      await input.press('Enter');
    }),
    wait('answer', async ctx => {
      // OpenCode prints "<model> · <seconds>s" under a reply once it is complete.
      await ctx.agentSandboxTerminalPage.waitForTerminalContent(
        new RegExp(`${MODEL.replace(/\./g, '\\.')} · [\\d.]+s`),
        STEP_TIMEOUT,
      );
    }),
    show('reply', async ctx => {
      // The TUI redraws constantly: its rows are replaced between finding one and measuring it, so
      // retry until a measurement sticks, then point at that spot rather than at the element.
      const reply = visibleTerminal(ctx)
        .rows.getByText(/· [\d.]+s/)
        .first();
      let box: { x: number; y: number; height: number } | undefined;
      await ctx
        .expect(async () => {
          box = (await reply.boundingBox()) ?? undefined;
          ctx.expect(box).toBeTruthy();
        })
        .toPass({ timeout: 10_000 });
      if (!box) {
        throw new Error('The reply is not on screen');
      }
      await ctx.glideTo(box.x + 80, box.y + box.height / 2);
    }),
    show('shell', async ctx => {
      await ctx.click(
        ctx.page.getByRole('region', { name: 'Tabs' }).getByRole('link', { name: 'Shell Terminal', exact: true }),
      );
      const terminal = visibleTerminal(ctx);
      await ctx.click(terminal.screen);
      await ctx.page.keyboard.type('cd hello-web && ls -a', { delay: 45 });
      await ctx.page.keyboard.press('Enter');
      await ctx.expect(terminal.rows).toContainText('README.md', { timeout: 60_000 });
    }),
    show('live-folder', async ctx => {
      await ctx.hover(visibleTerminal(ctx).rows.getByText('README.md'));
    }),
  ],
  cleanup: async ctx => {
    await ctx.navigationBar.navigateToSandboxesPage();
    await ctx.agentSandboxesPage.removeSandboxIfPresent(SANDBOX_NAME);
  },
});
