import { expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import { readFileSync } from 'node:fs';
import { createHash } from 'node:crypto';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

export const pages = [
  'index.html', 'projects.html', 'mairea.html', 'eames.html', 'farnsworth.html',
  'tugendhat.html', 'services.html', 'studio.html', 'contacts.html',
  'success.html', 'credits.html', '404.html',
];
export const widths = [320, 360, 390, 430, 768, 1024, 1280, 1440, 1920];
export const designGeometry = JSON.parse(readFileSync(new URL('./fixtures/design-geometry.json', import.meta.url), 'utf8')).viewports;
const projectRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const artifacts = path.resolve(process.env.QA_OUTPUT_DIR ?? path.join(projectRoot, '..', 'qa'));
const healthByPage = new WeakMap();

export async function settlePage(page) {
  await page.evaluate(() => document.fonts.ready);
  // Scroll through the real page so native lazy loading is exercised, not bypassed.
  await page.evaluate(async () => {
    const frame = () => new Promise((resolve) => requestAnimationFrame(() => requestAnimationFrame(resolve)));
    for (let y = 0; y < document.documentElement.scrollHeight; y += Math.max(200, innerHeight * 0.8)) {
      scrollTo(0, y);
      await frame();
    }
    scrollTo(0, 0);
    await frame();
    await Promise.all([...document.images].filter((image) => image.getClientRects().length > 0).map((image) => image.decode().catch(() => undefined)));
    // decode() makes pixels available; a subsequent paint is still needed before
    // a screenshot can reliably include the decoded bitmap.
    await frame();
  });
}

export async function expectNoOverflow(page) {
  const dimensions = await page.evaluate(() => ({
    viewport: document.documentElement.clientWidth,
    document: document.documentElement.scrollWidth,
    body: document.body.scrollWidth,
    outside: [...document.querySelectorAll('main *, header *, footer *')].filter((element) => {
      const style = getComputedStyle(element);
      const rect = element.getBoundingClientRect();
      if (style.display === 'none' || style.visibility === 'hidden' || rect.width === 0 || rect.height === 0) return false;
      if (element.closest('[hidden], dialog:not([open])') || style.position === 'fixed') return false;
      // Visually hidden accessibility text is deliberately outside the visual layout.
      if (style.clipPath !== 'none' || style.clip !== 'auto') return false;
      return rect.left < -1 || rect.right > document.documentElement.clientWidth + 1;
    }).slice(0, 8).map((element) => ({
      tag: element.tagName,
      className: element.className,
      text: element.textContent.trim().slice(0, 70),
    })),
  }));
  expect(dimensions.document, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.body, JSON.stringify(dimensions)).toBeLessThanOrEqual(dimensions.viewport + 1);
  expect(dimensions.outside, JSON.stringify(dimensions)).toEqual([]);
}

export async function expectDesignGutters(page, reference) {
  const header = await page.locator('.page-shell > .site-header').boundingBox();
  const main = await page.locator('#main').boundingBox();
  expect(header).not.toBeNull();
  expect(main).not.toBeNull();
  for (const [label, box] of [['header', header], ['main', main]]) {
    expect(Math.abs(box.x - reference.gutter), `${label}: left gutter from supplied design`).toBeLessThanOrEqual(1);
    expect(Math.abs(reference.width - box.x - box.width - reference.gutter), `${label}: right gutter from supplied design`).toBeLessThanOrEqual(1);
  }
  expect(Math.abs(header.y - reference.top), 'top page inset from supplied design').toBeLessThanOrEqual(1);
  expect(Math.abs(main.y - header.y - header.height - reference.sectionGap), 'header-to-main gap from supplied design').toBeLessThanOrEqual(1);
}

export function watchHealth(page) {
  const issues = { console: [], page: [], requests: [], responses: [], external: [] };
  healthByPage.set(page, issues);
  page.on('console', (message) => { if (message.type() === 'error') issues.console.push(message.text()); });
  page.on('pageerror', (error) => issues.page.push(error.message));
  page.on('requestfailed', (request) => {
    // Navigating away can legitimately cancel an in-flight image or ES module.
    // Match only the exact Chromium/Firefox/WebKit cancellation codes, not ordinary
    // failed requests (including Firefox NS_ERROR_FAILURE) or HTTP errors.
    const reason = request.failure()?.errorText;
    if (!['net::ERR_ABORTED', 'NS_BINDING_ABORTED', 'Load request cancelled'].includes(reason)) issues.requests.push(`${request.method()} ${request.url()}: ${reason}`);
  });
  page.on('response', (response) => { if (response.status() >= 400) issues.responses.push(`${response.status()} ${response.url()}`); });
  page.on('request', (request) => {
    if (/^https?:/.test(request.url()) && !['127.0.0.1', 'localhost'].includes(new URL(request.url()).hostname)) {
      issues.external.push(request.url());
    }
  });
  return issues;
}

export async function expectHealthy(page, issues) {
  expect(issues, JSON.stringify(issues, null, 2)).toEqual({ console: [], page: [], requests: [], responses: [], external: [] });
  const broken = await page.locator('img').evaluateAll((images) => images.filter((image) => image.getClientRects().length > 0 && (!image.complete || image.naturalWidth === 0)).map((image) => image.currentSrc || image.src));
  expect(broken, 'All image variants must load successfully.').toEqual([]);
}

export async function captureScreenshot(page, testInfo, options, label) {
  if (page.context().browser()?.browserType().name() !== 'webkit') return page.screenshot(options);
  // Playwright 1.66 inserts exactly "body {}" in WebKit to synchronize painting
  // (screenshotter.ts, inPagePrepareForScreenshots). Strict CSP correctly rejects
  // it. Observe that tool-only action; never relax CSP or ignore general errors.
  const knownText = "Refused to apply a stylesheet because its hash, its nonce, or 'unsafe-inline' does not appear in the style-src directive of the Content Security Policy.";
  const expectedStyleHash = createHash('sha256').update('body {}').digest('hex');
  const health = healthByPage.get(page);
  const healthStart = health?.console.length ?? 0;
  const errors = [];
  const listener = message => {
    if (message.type() === 'error') errors.push({ text: message.text(), location: message.location() });
  };
  await page.evaluate(() => {
    const state = { styles: [], violations: [] };
    state.observer = new MutationObserver(records => {
      for (const record of records) for (const node of record.addedNodes) {
        if (node instanceof HTMLStyleElement) state.styles.push(node.textContent);
      }
    });
    state.observer.observe(document, { subtree: true, childList: true });
    state.listener = event => state.violations.push({ directive: event.effectiveDirective, blockedURI: event.blockedURI, sourceFile: event.sourceFile, lineNumber: event.lineNumber });
    document.addEventListener('securitypolicyviolation', state.listener);
    window.__konturCaptureObservation = state;
  });
  page.on('console', listener);
  try {
    const screenshot = await page.screenshot(options);
    await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
    const observation = await page.evaluate(() => ({ styles: window.__konturCaptureObservation.styles, violations: window.__konturCaptureObservation.violations }));
    const hashes = observation.styles.map(style => createHash('sha256').update(style).digest('hex'));
    const violation = observation.violations[0];
    const recognized = hashes.length === 1 && hashes[0] === expectedStyleHash
      && observation.violations.length === 1 && violation.directive === 'style-src-elem'
      && violation.blockedURI === 'inline' && violation.sourceFile === '' && violation.lineNumber === 5
      && errors.length === 1 && errors[0].text === knownText;
    if (recognized && health) {
      const index = health.console.findIndex((text, index) => index >= healthStart && text === knownText);
      if (index >= 0) health.console.splice(index, 1);
    }
    await testInfo.attach(`capture-tooling-${label}`, {
      body: JSON.stringify({ engine: 'webkit', productionCspRelaxed: false, expectedStyleHash, insertedStyleHashes: hashes, ...observation, errors, recognizedPlaywrightCaptureOnly: recognized }, null, 2),
      contentType: 'application/json',
    });
    expect(recognized ? [] : errors, 'Unexpected console errors during screenshot; only the proven Playwright body {} CSP event can be isolated.').toEqual([]);
    return screenshot;
  } finally {
    page.off('console', listener);
    await page.evaluate(() => {
      const state = window.__konturCaptureObservation;
      state?.observer.disconnect();
      if (state) document.removeEventListener('securitypolicyviolation', state.listener);
      delete window.__konturCaptureObservation;
    }).catch(() => undefined);
  }
}

export async function capture(page, testInfo, name, width) {
  const crossBrowser = ['firefox-production', 'webkit-production'].includes(testInfo.project.name);
  if ((!crossBrowser && testInfo.project.name !== 'chromium-root') || ![1440, 768, 390].includes(width)) return;
  const directory = crossBrowser
    ? path.join(artifacts, 'screenshots', testInfo.project.use.browserName, String(width))
    : path.join(artifacts, 'screenshots', String(width));
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${name}.png`);
  await page.evaluate(async () => {
    // Form focus can scroll the page. A full-document screenshot from a scrolled
    // viewport may include the transformed, offscreen skip link in Chromium.
    // Restore the actual top-of-page view without hiding or changing any UI.
    scrollTo({ top: 0, left: 0, behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  // A fixed dialog occupies the viewport, not the height of the page behind it.
  await captureScreenshot(page, testInfo, { path: file, fullPage: name !== 'menu', animations: 'disabled' }, `${name}-${width}`);
  await testInfo.attach(`${name}-${width}`, { path: file, contentType: 'image/png' });
}

export function visibleCards(page) { return page.locator('[data-project]:visible'); }

export async function openCard(card) {
  if (await card.evaluate((element) => element.matches('a'))) await card.click();
  else await card.getByRole('link').first().click();
}
