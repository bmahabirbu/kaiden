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

// The application under the camera. Everything the recorder needs to know about this product
// is here: how the e2e suite launches it, the page objects demos reach through `ctx`, and its
// name. To record another Electron application with the same pipeline, replace this file.

import { readFile } from 'node:fs/promises';
import { dirname, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

import type { ElectronApplication, Page } from '@playwright/test';

// test and expect come through the e2e fixture module so both resolve the same @playwright/test copy.
import { closeAllWindows, expect, getFirstPage, launchElectronApp, test } from '/@/fixtures/electron-app';
import { NavigationBar } from '/@/model/navigation/navigation';
import { AgentSandboxCreatePage } from '/@/model/pages/agent-sandbox-create-page';
import { AgentSandboxTerminalPage } from '/@/model/pages/agent-sandbox-terminal-page';
import { AgentSandboxesPage } from '/@/model/pages/agent-sandboxes-page';
import { ExtensionsPage } from '/@/model/pages/extensions-page';
import { KnowledgePage } from '/@/model/pages/knowledge-page';
import { SettingsGatewaysPage } from '/@/model/pages/settings-gateways-tab-page';
import { SettingsMcpPage } from '/@/model/pages/settings-mcp-tab-page';
import { SettingsPage } from '/@/model/pages/settings-page';
import { SettingsSkillsPage } from '/@/model/pages/settings-skills-tab-page';
import { SkillsCreatePage } from '/@/model/pages/skills-create-page';

import type { DemoApp } from './src/define.ts';

/** Page objects from tests/playwright, built for the recorded window. */
export interface DemoPages {
  navigationBar: NavigationBar;
  settingsPage: SettingsPage;
  skillsPage: SettingsSkillsPage;
  skillsCreatePage: SkillsCreatePage;
  mcpPage: SettingsMcpPage;
  extensionsPage: ExtensionsPage;
  agentSandboxesPage: AgentSandboxesPage;
  agentSandboxCreatePage: AgentSandboxCreatePage;
  agentSandboxTerminalPage: AgentSandboxTerminalPage;
  knowledgePage: KnowledgePage;
  gatewaysPage: SettingsGatewaysPage;
}

const PRODUCT_FILE = resolve(dirname(fileURLToPath(import.meta.url)), '../../product.json');

export const app: DemoApp<DemoPages> = {
  test,
  expect,
  async productName(): Promise<string> {
    const product: unknown = JSON.parse(await readFile(PRODUCT_FILE, 'utf-8'));
    if (typeof product !== 'object' || product === null || !('name' in product) || typeof product.name !== 'string') {
      throw new Error(`${PRODUCT_FILE} has no "name"`);
    }
    return product.name;
  },
  launch: options => launchElectronApp(options),
  firstPage: electronApp => getFirstPage(electronApp),
  async close(electronApp: ElectronApplication): Promise<void> {
    await closeAllWindows(electronApp);
    await electronApp.close();
  },
  pages: (page: Page): DemoPages => ({
    navigationBar: new NavigationBar(page),
    settingsPage: new SettingsPage(page),
    skillsPage: new SettingsSkillsPage(page),
    skillsCreatePage: new SkillsCreatePage(page),
    mcpPage: new SettingsMcpPage(page),
    extensionsPage: new ExtensionsPage(page),
    agentSandboxesPage: new AgentSandboxesPage(page),
    agentSandboxCreatePage: new AgentSandboxCreatePage(page),
    agentSandboxTerminalPage: new AgentSandboxTerminalPage(page),
    knowledgePage: new KnowledgePage(page),
    gatewaysPage: new SettingsGatewaysPage(page),
  }),
};
