import { test, expect } from '@playwright/test';
import { mkdir } from 'node:fs/promises';
import path from 'node:path';
import { artifacts, pages, settlePage, expectNoOverflow, watchHealth, expectHealthy, visibleCards, captureScreenshot } from './helpers.mjs';

// Collected only by the explicit mobile projects in playwright.cross.config.mjs.
// These are browser device presets, not tests on real iPhone/Android hardware.
async function mobileCapture(page, testInfo, name) {
  const directory = path.join(artifacts, 'screenshots', testInfo.project.name);
  await mkdir(directory, { recursive: true });
  const file = path.join(directory, `${name}.png`);
  if (name !== 'menu') {
    // dialog.close() hides the dialog before its asynchronous close handler
    // releases body scroll locking. Wait for that real state, then exercise
    // lazy loading and painting again after the modal has left the top layer.
    // A decoded bitmap alone is not proof that the next capture includes it.
    await expect(page.locator('body')).not.toHaveClass(/menu-open/);
    await settlePage(page);
  }
  await page.evaluate(async () => {
    scrollTo({ top: 0, left: 0, behavior: 'instant' });
    await new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve)));
  });
  // CSS scale keeps evidence compact; the context still uses the preset's actual
  // DPR when selecting responsive image sources and rendering the page.
  await captureScreenshot(page, testInfo, { path: file, fullPage: name !== 'menu', scale: 'css', animations: 'disabled' }, `${testInfo.project.name}-${name}`);
  await testInfo.attach(`${testInfo.project.name}-${name}`, { path: file, contentType: 'image/png' });
}

for (const route of pages) {
  test(`mobile preset: ${route}, viewport, touch and responsive photographs`, async ({ page }, testInfo) => {
    const issues = watchHealth(page);
    const response = await page.goto(route, { waitUntil: 'load' });
    expect(response.status()).toBe(200);
    await expect(page).toHaveTitle(/КОНТУР|KONTUR/);
    await expect(page.getByRole('main')).toBeVisible();
    await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await settlePage(page);
    await expectNoOverflow(page);
    const measurements = await page.evaluate(() => ({
      innerWidth,
      devicePixelRatio,
      maxTouchPoints: navigator.maxTouchPoints,
      coarsePointer: matchMedia('(pointer: coarse)').matches,
      viewportMeta: document.querySelector('meta[name="viewport"]')?.content,
      bodyFont: getComputedStyle(document.body).fontFamily,
      headingFont: getComputedStyle(document.querySelector('h1')).fontFamily,
      photographs: [...document.images].filter(image => image.getClientRects().length > 0).map(image => ({
        alt: image.alt,
        source: new URL(image.currentSrc).pathname,
        width: image.naturalWidth,
        height: image.naturalHeight,
        box: { width: image.getBoundingClientRect().width, height: image.getBoundingClientRect().height },
        objectFit: getComputedStyle(image).objectFit,
      })),
    }));
    expect(measurements.innerWidth).toBe(testInfo.project.use.viewport.width);
    expect(measurements.devicePixelRatio).toBeCloseTo(testInfo.project.use.deviceScaleFactor, 2);
    expect(measurements.viewportMeta).toContain('width=device-width');
    expect(measurements.bodyFont).toContain('Manrope');
    expect(measurements.headingFont).toContain('Cormorant Garamond');
    const menuButton = page.getByRole('button', { name: 'Меню', exact: true });
    const box = await menuButton.boundingBox();
    expect(box.width).toBeGreaterThanOrEqual(44);
    expect(box.height).toBeGreaterThanOrEqual(44);
    // GTK WebKit reports maxTouchPoints=0 even with its working touch preset.
    // Record hardware-like properties unchanged, and prove actual trusted input
    // plus the user-visible menu response instead of claiming real iOS hardware.
    await page.evaluate(() => {
      window.__konturTouchEvidence = [];
      for (const type of ['touchstart', 'touchend']) {
        document.addEventListener(type, event => window.__konturTouchEvidence.push({ type: event.type, isTrusted: event.isTrusted, touches: event.touches.length }), { once: true });
      }
    });
    await menuButton.tap();
    await expect(page.getByRole('dialog')).toBeVisible();
    const touchEvents = await page.evaluate(() => {
      const events = window.__konturTouchEvidence;
      delete window.__konturTouchEvidence;
      return events;
    });
    expect(touchEvents).toEqual([
      { type: 'touchstart', isTrusted: true, touches: 1 },
      { type: 'touchend', isTrusted: true, touches: 0 },
    ]);
    await page.getByRole('dialog').getByRole('button', { name: 'Закрыть', exact: true }).tap();
    await expect(page.getByRole('dialog')).not.toBeVisible();
    await expectHealthy(page, issues);
    await testInfo.attach('mobile-rendering-evidence', { body: JSON.stringify({ realDevice: false, project: testInfo.project.name, ...measurements, touchEvents }, null, 2), contentType: 'application/json' });
    await mobileCapture(page, testInfo, route.replace('.html', ''));
    await expectHealthy(page, issues);
  });
}

test('mobile touch journey: filters, return, menu, errors and private demo confirmation', async ({ page, context }, testInfo) => {
  const issues = watchHealth(page);
  const sent = [];
  page.on('request', request => {
    if (request.method() !== 'GET' || ['fetch', 'xhr'].includes(request.resourceType()) || /QA-mobile-privacy|mobile%40example|mobile@example/i.test(request.url())) sent.push(request.url());
  });
  await page.goto('index.html');
  await page.getByRole('link', { name: 'Смотреть проекты', exact: true }).tap();
  await expect(page).toHaveURL(/projects\.html$/);
  const filter = page.getByRole('button', { name: 'Интерьеры', exact: true });
  await filter.tap();
  await expect(filter).toHaveAttribute('aria-pressed', 'true');
  await expect(visibleCards(page)).toHaveCount(2);
  const card = visibleCards(page).first();
  if (await card.evaluate(element => element.matches('a'))) await card.tap();
  else await card.getByRole('link').first().tap();
  await page.locator('[data-back-to-projects]').tap();
  expect(new URL(page.url()).searchParams.get('category')).toBe('interiors');
  await expect(visibleCards(page)).toHaveCount(2);
  await page.getByRole('button', { name: 'Меню', exact: true }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  await mobileCapture(page, testInfo, 'menu');
  await page.locator('.menu-links').getByRole('link', { name: 'Контакты', exact: true }).tap();
  await expect(page).toHaveURL(/contacts\.html$/);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  const form = page.locator('#contact-form');
  const name = form.locator('[name="display_name"]');
  const email = form.locator('[name="email"]');
  const message = form.locator('[name="message"]');
  const submit = form.getByRole('button', { name: 'Проверить заявку', exact: true });
  await submit.tap();
  await expect(name).toBeFocused();
  for (const field of [name, email, message]) await expect(field).toHaveAttribute('aria-invalid', 'true');
  await mobileCapture(page, testInfo, 'contacts-errors');
  await name.fill('QA-mobile-privacy');
  await email.fill('incorrect-email');
  await message.fill('Вымышленный пример для проверки интерфейса.');
  await submit.tap();
  await expect(email).toBeFocused();
  await expect(email).toHaveAttribute('aria-invalid', 'true');
  await email.fill('mobile@example.test');
  await submit.tap();
  await expect(page).toHaveURL(/success\.html$/);
  await expect(page.getByRole('main')).toContainText(/демо|демонстрац/i);
  await settlePage(page);
  await expectHealthy(page, issues);
  expect(sent).toEqual([]);
  expect(await context.cookies()).toEqual([]);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
  await page.goBack();
  for (const field of [name, email, message]) await expect(field).toHaveValue('');
});

test('mobile landscape resize closes the menu and preserves readable layout', async ({ page }, testInfo) => {
  await page.goto('index.html');
  await page.getByRole('button', { name: 'Меню', exact: true }).tap();
  await expect(page.getByRole('dialog')).toBeVisible();
  const portrait = testInfo.project.use.viewport;
  await page.setViewportSize({ width: portrait.height, height: portrait.width });
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.locator('body')).not.toHaveClass(/menu-open/);
  for (const route of ['index.html', 'projects.html', 'mairea.html', 'contacts.html']) {
    await page.goto(route);
    await settlePage(page);
    await expectNoOverflow(page);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  }
  await mobileCapture(page, testInfo, 'contacts-landscape');
});
