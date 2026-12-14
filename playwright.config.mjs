import { defineConfig, devices } from '@playwright/test';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const root = path.dirname(fileURLToPath(import.meta.url));
const artifacts = path.resolve(process.env.QA_OUTPUT_DIR ?? path.join(root, '..', 'qa'));
const production = process.env.PLAYWRIGHT_SITE_PATH !== undefined;
const deployedPath = production ? process.env.PLAYWRIGHT_SITE_PATH : '/kontur-architecture/';
const basePath = `${`/${deployedPath}`.replace(/\/+/g, '/').replace(/\/+$/, '')}/`;
if (!/^\/(?:[A-Za-z0-9._~-]+\/)*$/.test(basePath) || basePath.includes('..')) {
  throw new Error('PLAYWRIGHT_SITE_PATH must be a plain deployment path, such as /kontur-architecture/.');
}
const localUrl = `http://127.0.0.1:4174${basePath}`;

export default defineConfig({
  testDir: './tests',
  fullyParallel: true,
  forbidOnly: Boolean(process.env.CI),
  retries: process.env.CI ? 1 : 0,
  workers: process.env.CI ? 2 : 4,
  timeout: 45_000,
  expect: { timeout: 7_000 },
  outputDir: path.join(artifacts, 'test-results'),
  reporter: [
    ['list'],
    ['json', { outputFile: path.join(artifacts, 'playwright-results.json') }],
    ['html', { outputFolder: path.join(artifacts, 'playwright-report'), open: 'never' }],
  ],
  use: {
    ...devices['Desktop Chrome'],
    locale: 'ru-RU',
    timezoneId: 'Europe/Moscow',
    colorScheme: 'light',
    trace: 'retain-on-failure',
    screenshot: 'only-on-failure',
    video: 'off',
    launchOptions: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH
      ? { executablePath: process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH }
      : {},
  },
  projects: production ? [
    { name: 'chromium-production', use: { baseURL: localUrl }, testIgnore: '**/production-build.spec.mjs' },
  ] : [
    { name: 'chromium-root', use: { baseURL: 'http://127.0.0.1:4173/' } },
    {
      name: 'chromium-subpath',
      use: { baseURL: 'http://127.0.0.1:4174/kontur-architecture/' },
      testIgnore: ['**/accessibility.spec.mjs', '**/production-build.spec.mjs'],
    },
  ],
  webServer: [
    ...(!production ? [
    {
      command: 'node scripts/serve.mjs --dir _site --host 127.0.0.1 --port 4173',
      url: 'http://127.0.0.1:4173/',
      reuseExistingServer: !process.env.CI,
      timeout: 15_000,
    },
    ] : []),
    {
      command: `node scripts/serve.mjs --dir _site --host 127.0.0.1 --port 4174 --base ${basePath}`,
      url: localUrl,
      reuseExistingServer: !process.env.CI,
      timeout: 15_000,
    },
  ],
});
