import { test, expect } from '@playwright/test';
import { cp, mkdir, mkdtemp, readFile, rm, writeFile } from 'node:fs/promises';
import { spawn, execFile } from 'node:child_process';
import { once } from 'node:events';
import { promisify } from 'node:util';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { pages } from './helpers.mjs';

const root = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const exec = promisify(execFile);

test('production metadata and a nested 404 use the actual deployment directory', async ({ browser }, testInfo) => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'kontur-build-'));
  let server;
  let context;
  try {
    await mkdir(path.join(fixture, 'scripts'));
    await Promise.all([
      ...pages.map((file) => cp(path.join(root, file), path.join(fixture, file))),
      cp(path.join(root, 'assets'), path.join(fixture, 'assets'), { recursive: true }),
      cp(path.join(root, 'scripts/build.mjs'), path.join(fixture, 'scripts/build.mjs')),
    ]);
    // Reserved .invalid is a test fixture, never a claimed or published address.
    const siteUrl = 'https://publication-check.invalid/kontur-architecture/';
    await exec(process.execPath, [path.join(fixture, 'scripts/build.mjs')], { env: { ...process.env, SITE_URL: siteUrl } });
    const output = path.join(fixture, '_site');
    const index = await readFile(path.join(output, 'index.html'), 'utf8');
    const sitemap = await readFile(path.join(output, 'sitemap.xml'), 'utf8');
    const robots = await readFile(path.join(output, 'robots.txt'), 'utf8');
    const notFound = await readFile(path.join(output, '404.html'), 'utf8');
    expect(index).toContain(`<link rel="canonical" href="${siteUrl}">`);
    expect(index).toContain(`<meta property="og:url" content="${siteUrl}">`);
    expect(index).toMatch(/<meta property="og:image" content="https:\/\/publication-check\.invalid\/kontur-architecture\/assets\//);
    expect(index).not.toContain('noindex');
    expect((sitemap.match(/<url>/g) ?? []).length).toBe(10);
    expect(sitemap).not.toMatch(/success\.html|404\.html/);
    expect(robots).toContain(`Sitemap: ${siteUrl}sitemap.xml`);
    expect(notFound).not.toMatch(/<base\b/i);
    expect(notFound).toContain('href="/kontur-architecture/assets/styles.css"');
    expect(notFound).toContain('href="#main"');
    expect(notFound).toContain('noindex, follow');
    const staticCheck = await exec(process.execPath, [path.join(root, 'scripts/check.mjs'), '--dir', output]);
    expect(staticCheck.stdout).toContain('Static checks passed');

    server = spawn(process.execPath, [path.join(root, 'scripts/serve.mjs'), '--dir', output, '--port', '4189', '--base', '/kontur-architecture/'], { stdio: ['ignore', 'pipe', 'pipe'] });
    await Promise.race([
      once(server.stdout, 'data'),
      once(server, 'error').then(([error]) => { throw error; }),
      once(server, 'exit').then(([code]) => { throw new Error(`Fixture server exited early: ${code}`); }),
    ]);
    const modes = [];
    for (const javaScriptEnabled of [true, false]) {
      context = await browser.newContext({ javaScriptEnabled });
      const page = await context.newPage();
      const failures = [];
      page.on('response', (response) => {
        if (response.status() >= 400 && response.request().resourceType() !== 'document') failures.push(response.url());
      });
      const missingURL = 'http://127.0.0.1:4189/kontur-architecture/unknown/nested-page';
      const response = await page.goto(missingURL);
      expect(response.status()).toBe(404);
      await page.evaluate(() => document.fonts.ready);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      expect(await page.evaluate(() => getComputedStyle(document.body).fontFamily)).toContain('Manrope');
      expect(failures).toEqual([]);
      const localLinks = await page.locator('a[href]:not(.skip-link)').evaluateAll((anchors) => anchors.map((anchor) => anchor.href));
      expect(localLinks.every((href) => !href.includes('/unknown/'))).toBe(true);
      await page.keyboard.press('Tab');
      await expect(page.locator('.skip-link')).toBeFocused();
      await page.keyboard.press('Enter');
      await expect(page).toHaveURL(`${missingURL}#main`);
      await expect(page.locator('main')).toBeFocused();
      await expect(page.getByRole('heading', { level: 1 })).toHaveText('Страница не найдена');
      modes.push({ javaScriptEnabled, nested404: response.status(), failedAssets: failures, checkedLocalLinks: localLinks.length, skipStayedOn404: true });
      await context.close();
      context = undefined;
    }
    await testInfo.attach('production-build-evidence', {
      body: JSON.stringify({ fixtureUrl: siteUrl, sitemapEntries: 10, modes }, null, 2),
      contentType: 'application/json',
    });
  } finally {
    if (context) await context.close();
    if (server) { server.kill('SIGTERM'); await once(server, 'exit').catch(() => undefined); }
    await rm(fixture, { recursive: true, force: true });
  }
});

test('static publication gate rejects broken anchors, duplicate IDs and external runtime assets', async () => {
  const fixture = await mkdtemp(path.join(tmpdir(), 'kontur-static-gate-'));
  try {
    await Promise.all([
      ...pages.map(file => cp(path.join(root, file), path.join(fixture, file))),
      cp(path.join(root, 'assets'), path.join(fixture, 'assets'), { recursive: true }),
    ]);
    const checker = [path.join(root, 'scripts/check.mjs'), '--dir', fixture];
    expect((await exec(process.execPath, checker)).stdout).toContain('Static checks passed');
    const indexPath = path.join(fixture, 'index.html');
    const original = await readFile(indexPath, 'utf8');
    const corrupted = original
      .replace('</head>', '<link rel="stylesheet" href="https://runtime-check.invalid/style.css"><link rel="preload" as="font" href="https://runtime-check.invalid/font.woff2"></head>')
      .replace(/(<source\b[^>]*\bsrcset=")[^"]+/, '$1https://runtime-check.invalid/image.avif 1280w')
      .replace('</main>', '<span id="main"></span><a href="credits.html#missing-from-qa">Broken fixture anchor</a></main>');
    await writeFile(indexPath, corrupted);
    const cssPath = path.join(fixture, 'assets/styles.css');
    await writeFile(cssPath, `${await readFile(cssPath, 'utf8')}\n.qa-fixture { background-image: url("https://runtime-check.invalid/photo.png"); }\n`);
    const result = await exec(process.execPath, checker).then(
      value => ({ code: 0, output: value.stdout + value.stderr }),
      error => ({ code: error.code, output: error.stdout + error.stderr }),
    );
    expect(result.code).toBe(1);
    for (const message of ['duplicate id', 'missing anchor', 'external runtime link', 'external runtime srcset', 'external runtime CSS URL']) {
      expect(result.output, message).toContain(message);
    }
    expect(result.output).toContain('https://runtime-check.invalid/style.css');
    expect(result.output).toContain('https://runtime-check.invalid/font.woff2');
  } finally {
    await rm(fixture, { recursive: true, force: true });
  }
});
