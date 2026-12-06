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

import { expect, type Locator, type Page } from '@playwright/test';

import { TIMEOUTS } from '/@/model/core/types';

import { BasePage } from './base-page';

/** Settings > OpenShell > Gateways, with its "Create local gateway" dialog. */
export class SettingsGatewaysPage extends BasePage {
  readonly content: Locator;
  readonly createButton: Locator;
  readonly activeGateway: Locator;

  readonly createDialog: Locator;
  readonly driverDropdown: Locator;
  readonly nameInput: Locator;
  readonly bindAddressInput: Locator;
  readonly portInput: Locator;
  readonly dialogCreateButton: Locator;
  readonly dialogCancelButton: Locator;

  constructor(page: Page) {
    super(page);
    this.content = page.getByRole('region', { name: 'Content' }).getByRole('region', { name: 'Gateways', exact: true });
    this.createButton = this.content.getByRole('button', { name: 'Create local gateway' });
    this.activeGateway = this.content.getByRole('region', { name: /^Active gateway / });

    this.createDialog = page.getByRole('dialog', { name: 'Create local gateway' });
    this.driverDropdown = this.createDialog.locator('button[name="gateway-driver"]');
    this.nameInput = this.createDialog.getByLabel('Gateway name');
    this.bindAddressInput = this.createDialog.getByLabel('Gateway bind address');
    this.portInput = this.createDialog.getByLabel('Gateway port');
    this.dialogCreateButton = this.createDialog.getByRole('button', { name: 'Create', exact: true });
    this.dialogCancelButton = this.createDialog.getByRole('button', { name: 'Cancel', exact: true });
  }

  async waitForLoad(): Promise<void> {
    await expect(this.content).toBeVisible({ timeout: TIMEOUTS.SHORT });
  }

  /** The card of a gateway, whether or not it is the active one. */
  getGateway(name: string): Locator {
    const escaped = name.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    return this.content.getByRole('region', { name: new RegExp(`^(Active gateway|Gateway) ${escaped}$`) });
  }

  getStopButton(name: string): Locator {
    return this.content.getByRole('button', { name: `Stop gateway ${name}`, exact: true });
  }

  /** An option in the open driver dropdown: VM, Podman or Docker. */
  getDriverOption(label: string): Locator {
    return this.driverDropdown.locator('..').getByRole('button', { name: label, exact: true }).last();
  }

  /** A validation or creation error shown in the create dialog. */
  getDialogError(text: string | RegExp): Locator {
    return this.createDialog.getByText(text);
  }
}
