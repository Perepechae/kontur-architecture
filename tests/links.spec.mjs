import { test, expect } from '@playwright/test';
import { pages } from './helpers.mjs';

test('all internal links and fragments resolve inside the deployment directory', async ({ page, request }, testInfo) => {
  const base = new URL(testInfo.project.use.baseURL);
  const links = new Set();
  for (const route of pages) {
    await page.goto(route);
    for (const href of await page.locator('a[href]').evaluateAll((anchors) => anchors.map((anchor) => anchor.href))) {
      if (!href.startsWith(base.origin)) continue;
      const url = new URL(href);
      expect(url.pathname.startsWith(base.pathname), `Link escapes the GitHub Pages subdirectory: ${href}`).toBe(true);
      links.add(href);
    }
  }
  for (const href of links) {
    const response = await request.get(href);
    expect(response.status(), href).toBe(200);
    const hash = new URL(href).hash;
    if (hash) {
      const body = await response.text();
      const id = decodeURIComponent(hash.slice(1));
      expect(body.includes(`id="${id}"`) || body.includes(`id='${id}'`), `Missing anchor ${href}`).toBe(true);
    }
  }
});

test('published output excludes project source, dependencies and personal files', async ({ request }) => {
  for (const file of ['package.json', 'package-lock.json', '.git/config', '.env', 'scripts/build.mjs', 'node_modules/@playwright/test/package.json', 'docs/HANDOFF.md']) {
    const response = await request.get(file);
    expect([400, 403, 404], file).toContain(response.status());
  }
  await expect((await request.get('robots.txt')).ok()).toBeTruthy();
  await expect((await request.get('sitemap.xml')).ok()).toBeTruthy();
});
