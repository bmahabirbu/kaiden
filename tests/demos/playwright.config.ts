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
import type { PlaywrightTestConfig } from '@playwright/test';

// Only the recorder runs under Playwright. One worker: each demo owns the app and the container engine.
const config: PlaywrightTestConfig = {
  testDir: './src',
  testMatch: ['record.pw.ts'],
  timeout: 20 * 60_000,
  retries: 0,
  workers: 1,
  reporter: [['list']],
  use: {
    actionTimeout: 15_000,
  },
  outputDir: './out/.playwright',
};

export default config;
