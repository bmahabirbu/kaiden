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

import { defineDemo, show } from '../src/define.ts';

const SKILL_NAME = 'release-notes';

export default defineDemo({
  name: 'add-a-skill',
  steps: [
    show('open-settings', async ctx => {
      await ctx.click(ctx.navigationBar.settingsLink);
      await ctx.settingsPage.waitForLoad();
    }),
    show('open-skills', async ctx => {
      await ctx.click(ctx.settingsPage.skillsTab);
      await ctx.skillsPage.waitForLoad();
    }),
    show('new-skill', async ctx => {
      await ctx.click(ctx.skillsPage.newSkillButton);
      await ctx.skillsCreatePage.waitForLoad();
    }),
    show('fill-form', async ctx => {
      const form = ctx.skillsCreatePage;
      await ctx.type(form.nameInput, SKILL_NAME);
      await ctx.type(form.descriptionInput, 'Drafts release notes from merged pull requests');
      await ctx.click(form.contentTextarea);
      await form.contentTextarea.fill(
        '# Release notes\n\nList the pull requests merged since the last tag.\nGroup them into features, fixes and chores.',
      );
    }),
    show('create', async ctx => {
      await ctx.click(ctx.skillsCreatePage.createButton);
      await ctx.skillsPage.waitForLoad();
      await ctx.skillsPage.ensureRowExists(SKILL_NAME);
      await ctx.expect(ctx.skillsPage.table).toBeVisible();
    }),
  ],
});
