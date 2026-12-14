import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const artifacts = path.resolve(process.env.QA_OUTPUT_DIR ?? path.join(root, '..', 'qa-cross-browser'));
const deploymentPath = process.env.PLAYWRIGHT_SITE_PATH ?? '/kontur-architecture/';
const basePath = `${`/${deploymentPath}`.replace(/\/+/g, '/').replace(/\/+$/, '')}/`;
if (!/^\/(?:[A-Za-z0-9._~-]+\/)*$/.test(basePath) || basePath.includes('..')) {
  throw new Error('PLAYWRIGHT_SITE_PATH must be a plain deployment path.');
}
const baseURL = `http://127.0.0.1:4174${basePath}`;

export default defineConfig({
  testDir: './tests',
  // The same layout, geometry, interactions, privacy, links and axe assertions
  // used by Chromium run against the actual production files in both engines.
  testIgnore: '**/production-build.spec.mjs',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: 0,
  workers: 2,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  outputDir: path.join(artifacts, 'test-results'),
  reporter: [
    ['list'],
    ['json', { outputFile: path.join(artifacts, 'playwright-results.json') }],
    ['html', { outputFolder: path.join(artifacts, 'playwright-report'), open: 'never' }],
  ],
  use: {
    baseURL,
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    colorScheme: 'light',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
  },
  projects: [
    { name: 'firefox-production', use: { ...devices['Desktop Firefox'], browserName: 'firefox' } },
    { name: 'webkit-production', use: { ...devices['Desktop Safari'], browserName: 'webkit' } },
    {
      name: 'webkit-mobile-emulation',
      testMatch: '**/mobile-emulation.check.mjs',
      use: { ...devices['iPhone 13'], browserName: 'webkit' },
    },
    {
      name: 'chromium-mobile-emulation',
      testMatch: '**/mobile-emulation.check.mjs',
      use: {
        ...devices['Pixel 7'],
        browserName: 'chromium',
        launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
          ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
          : {},
      },
    },
  ],
  webServer: {
    command: `node scripts/serve.mjs --dir _site --host 127.0.0.1 --port 4174 --base ${basePath}`,
    url: baseURL,
    reuseExistingServer: !process.env.CI,
    timeout: 15_000,
  },
});
