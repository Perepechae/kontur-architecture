import { test, expect } from '@playwright/test';
import { settlePage, expectNoOverflow, capture, visibleCards, openCard, watchHealth, expectHealthy } from './helpers.mjs';

for (const width of [1440, 768, 390]) {
  test(`catalog filters and return context at ${width}px`, async ({ page }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const issues = watchHealth(page);
    await page.goto('projects.html');
    await expect(visibleCards(page)).toHaveCount(4);
    for (const [label, category, screenshot] of [
      ['Дома', 'houses', 'projects-houses'],
      ['Интерьеры', 'interiors', 'projects-interiors'],
    ]) {
      const filter = page.getByRole('button', { name: label, exact: true });
      await filter.click();
      await expect(filter).toHaveAttribute('aria-pressed', 'true');
      expect(new URL(page.url()).searchParams.get('category')).toBe(category);
      await expect(visibleCards(page)).toHaveCount(2);
      await settlePage(page);
      await expectNoOverflow(page);
      await capture(page, testInfo, screenshot, width);
      await openCard(visibleCards(page).first());
      await expect(page.locator('[data-back-to-projects]')).toBeVisible();
      await page.locator('[data-back-to-projects]').click();
      expect(new URL(page.url()).searchParams.get('category')).toBe(category);
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(visibleCards(page)).toHaveCount(2);
      await openCard(visibleCards(page).first());
      await page.goBack();
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(visibleCards(page)).toHaveCount(2);
      await openCard(visibleCards(page).first());
      if (width === 390) {
        await page.getByRole('button', { name: 'Меню', exact: true }).click();
        await page.locator('.menu-links').getByRole('link', { name: 'Проекты', exact: true }).click();
      } else {
        await page.locator('.desktop-nav').getByRole('link', { name: 'Проекты', exact: true }).click();
      }
      expect(new URL(page.url()).searchParams.get('category')).toBe(category);
      await expect(page.getByRole('button', { name: label, exact: true })).toHaveAttribute('aria-pressed', 'true');
      await expect(visibleCards(page)).toHaveCount(2);
    }
    await page.getByRole('button', { name: 'Все', exact: true }).click();
    await expect(visibleCards(page)).toHaveCount(4);
    await page.reload();
    await expect(visibleCards(page)).toHaveCount(4);
    await settlePage(page);
    await expectHealthy(page, issues);
  });

  test(`demo form errors, example and confirmation at ${width}px`, async ({ page, context }, testInfo) => {
    await page.setViewportSize({ width, height: 900 });
    const issues = watchHealth(page);
    const sent = [];
    page.on('request', (request) => {
      if (request.method() !== 'GET' || ['fetch', 'xhr'].includes(request.resourceType()) || /qa%40example|qa@example|QA-privacy|anna%40example|anna@example/i.test(request.url())) sent.push(request.url());
    });
    await page.goto('contacts.html');
    const form = page.locator('#contact-form');
    await expect(form).toBeVisible();
    const name = form.locator('[name="display_name"]');
    const email = form.locator('[name="email"]');
    const message = form.locator('[name="message"]');
    await form.getByRole('button', { name: 'Проверить заявку', exact: true }).click();
    await expect(name).toBeFocused();
    for (const input of [name, email, message]) {
      await expect(input).toHaveAttribute('aria-invalid', 'true');
      const describedBy = await input.getAttribute('aria-describedby');
      expect(describedBy).toBeTruthy();
      const ids = describedBy.split(/\s+/);
      expect(await Promise.all(ids.map((id) => page.locator(`[id="${id}"]`).count()))).not.toContain(0);
    }
    await expectNoOverflow(page);
    await capture(page, testInfo, 'contacts-errors', width);
    await name.fill('QA-privacy');
    await email.fill('incorrect-email');
    await message.fill('Демонстрационная проверка формы.');
    await form.getByRole('button', { name: 'Проверить заявку', exact: true }).click();
    await expect(email).toHaveAttribute('aria-invalid', 'true');
    await expect(email).toBeFocused();
    await email.fill('qa@example.test');
    await message.fill('   ');
    await form.getByRole('button', { name: 'Проверить заявку', exact: true }).click();
    await expect(message).toHaveAttribute('aria-invalid', 'true');
    await expect(message).toBeFocused();
    await expect(page.locator('#message-error')).toHaveText('Добавьте краткое описание');
    await page.getByRole('button', { name: /Заполнить пример/ }).click();
    await expect(name).not.toHaveValue('');
    await expect(email).toHaveValue(/.+@.+\..+/);
    await expect(message).not.toHaveValue('');
    await expect(form.locator('[aria-invalid="true"]')).toHaveCount(0);
    await capture(page, testInfo, 'contacts-example', width);
    await name.fill('QA-privacy');
    await email.fill('qa@example.test');
    await form.getByRole('button', { name: 'Проверить заявку', exact: true }).click();
    await expect(page).toHaveURL(/success\.html$/);
    await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
    await expect(page.getByRole('main')).toContainText(/демо|демонстрац/i);
    expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
    expect(await context.cookies()).toEqual([]);
    expect(sent).toEqual([]);
    await expect(page.locator('body')).not.toContainText('QA-privacy');
    await settlePage(page);
    await expectHealthy(page, issues);
    // Returning to the form must not resurrect the submitted personal draft via bfcache.
    await page.goBack();
    await expect(page.locator('[name="display_name"]')).toHaveValue('');
    await expect(page.locator('[name="email"]')).toHaveValue('');
    await expect(page.locator('[name="message"]')).toHaveValue('');
  });
}

test('mobile menu: keyboard, Escape, close, focus return and link navigation', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('index.html');
  const trigger = page.getByRole('button', { name: 'Меню', exact: true });
  await trigger.focus();
  await page.keyboard.press('Enter');
  const dialog = page.getByRole('dialog');
  await expect(dialog).toBeVisible();
  await expect(trigger).toHaveAttribute('aria-expanded', 'true');
  const focusableCount = await dialog.locator('a[href], button:not([disabled]), [tabindex="0"]').count();
  for (const key of ['Tab', 'Shift+Tab']) {
    for (let iteration = 0; iteration < focusableCount + 2; iteration += 1) {
      await page.keyboard.press(key);
      expect(await dialog.evaluate((element) => element.contains(document.activeElement))).toBe(true);
    }
  }
  await expectNoOverflow(page);
  await capture(page, testInfo, 'menu', 390);
  await page.keyboard.press('Escape');
  await expect(dialog).not.toBeVisible();
  await expect(trigger).toBeFocused();
  await expect(trigger).toHaveAttribute('aria-expanded', 'false');
  await trigger.click();
  await dialog.getByRole('button', { name: /Закрыть/ }).click();
  await expect(trigger).toBeFocused();
  await trigger.click();
  await page.setViewportSize({ width: 1440, height: 900 });
  await expect(dialog).not.toBeVisible();
  const desktopBrand = page.locator('.page-shell > .site-header .wordmark');
  await expect(desktopBrand).toBeVisible();
  await expect(desktopBrand).toBeFocused();
  await expect(page.locator('body')).not.toHaveClass(/menu-open/);
  await expect(page.locator('.menu-toggle')).toHaveAttribute('aria-expanded', 'false');
  await page.setViewportSize({ width: 390, height: 844 });
  await trigger.click();
  await dialog.getByRole('link', { name: 'Проекты', exact: true }).click();
  await expect(page).toHaveURL(/projects\.html$/);
  await expect(page.getByRole('dialog')).not.toBeVisible();
  await expect(page.getByRole('button', { name: 'Меню', exact: true })).toHaveAttribute('aria-expanded', 'false');
});

test('filters handle direct links, unknown categories and browser history', async ({ page }) => {
  await page.goto('projects.html?category=interiors');
  await expect(visibleCards(page)).toHaveCount(2);
  await expect(page.getByRole('button', { name: 'Интерьеры', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await page.getByRole('button', { name: 'Дома', exact: true }).click();
  await page.goBack();
  await expect(page.getByRole('button', { name: 'Интерьеры', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(visibleCards(page)).toHaveCount(2);
  await page.goto('projects.html?category=%3Cimg%20src=x%20onerror=alert(1)%3E');
  await expect(visibleCards(page)).toHaveCount(4);
  await expect(page.getByRole('button', { name: 'Все', exact: true })).toHaveAttribute('aria-pressed', 'true');
  await expect(page.locator('img[src="x"]')).toHaveCount(0);
});

test('site remains navigable with JavaScript disabled', async ({ browser }, testInfo) => {
  const context = await browser.newContext({ javaScriptEnabled: false, baseURL: testInfo.project.use.baseURL, viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('projects.html');
  await expect(visibleCards(page)).toHaveCount(4);
  await openCard(visibleCards(page).first());
  await expect(page.locator('[data-back-to-projects]')).toBeVisible();
  await page.locator('[data-back-to-projects]').click();
  await expect(page).toHaveURL(/projects\.html/);
  await page.goto('contacts.html');
  await expect(page.getByRole('main')).toContainText(/JavaScript|браузер/i);
  for (const control of await page.locator('#contact-form input, #contact-form textarea, #contact-form button').all()) await expect(control).toBeDisabled();
  await expect(page.locator('.menu-toggle')).not.toBeVisible();
  await context.close();
});

test('a failed JavaScript module leaves an explained, disabled form without native data transport', async ({ page, context }) => {
  await page.route('**/assets/js/main.js', route => route.abort('failed'));
  await page.goto('contacts.html');
  await expect(page.locator('#form-unavailable')).toBeVisible();
  await expect(page.locator('#form-unavailable')).toContainText(/JavaScript/);
  const form = page.locator('#contact-form');
  for (const control of await form.locator('input, textarea, button').all()) await expect(control).toBeDisabled();
  const requests = [];
  page.on('request', request => {
    if (request.isNavigationRequest() || request.method() !== 'GET' || ['fetch', 'xhr'].includes(request.resourceType()) || /QA-privacy|qa%40example|qa@example/i.test(request.url()) || request.postData()) {
      requests.push({ method: request.method(), type: request.resourceType(), url: request.url(), data: request.postData() });
    }
  });
  const before = page.url();
  // Even an accidental native submission must not navigate or send a draft when
  // the JS cancellation handler could not load. The values are test fixtures.
  await form.evaluate(element => {
    element.elements.display_name.value = 'QA-privacy';
    element.elements.email.value = 'qa@example.test';
    element.elements.message.value = 'Fictional test data';
    element.requestSubmit();
  });
  await page.evaluate(() => new Promise(resolve => requestAnimationFrame(() => requestAnimationFrame(resolve))));
  expect(page.url()).toBe(before);
  expect(requests).toEqual([]);
  expect(await page.evaluate(() => ({ local: localStorage.length, session: sessionStorage.length }))).toEqual({ local: 0, session: 0 });
  expect(await context.cookies()).toEqual([]);
});

test('reflow at 640 CSS px, doubled inherited text and keyboard focus (not native browser zoom)', async ({ page }) => {
  // A 1280 CSS-pixel desktop at 200% zoom exposes a 640 CSS-pixel layout viewport.
  // This checks WCAG reflow without pretending deviceScaleFactor is browser zoom.
  await page.setViewportSize({ width: 640, height: 450 });
  for (const route of ['index.html', 'projects.html', 'mairea.html', 'services.html', 'studio.html', 'contacts.html', 'credits.html']) {
    await page.goto(route);
    await settlePage(page);
    await expectNoOverflow(page);
  }
  // Increase inherited body text separately; px-sized headings and controls are
  // not enlarged by this root-font check. This still does not emulate native zoom.
  await page.setViewportSize({ width: 1280, height: 900 });
  await page.goto('contacts.html');
  await page.evaluate(() => { document.documentElement.style.fontSize = '200%'; });
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).fontSize)).toBe('32px');
  await expect(page.locator('.page-intro .lede')).toHaveCSS('font-size', '32px');
  await expectNoOverflow(page);
  await page.keyboard.press('Tab');
  const outline = await page.evaluate(() => {
    const style = getComputedStyle(document.activeElement);
    return { width: parseFloat(style.outlineWidth), style: style.outlineStyle };
  });
  expect(outline.width).toBeGreaterThan(0);
  expect(outline.style).not.toBe('none');
});

test('reduced motion preference disables animations and transitions', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await page.goto('index.html');
  const excessiveMotion = await page.evaluate(() => [...document.querySelectorAll('*')].filter((element) => {
    const style = getComputedStyle(element);
    const animation = style.animationName !== 'none' && style.animationDuration.split(',').some(duration => parseFloat(duration) > 0.01);
    const transition = style.transitionDuration.split(',').some(duration => parseFloat(duration) > 0.01);
    return animation || transition;
  }).map((element) => element.className));
  expect(excessiveMotion).toEqual([]);
  expect(await page.evaluate(() => getComputedStyle(document.documentElement).scrollBehavior)).not.toBe('smooth');
});

test('forced colors keeps form boundaries and keyboard focus visible', async ({ page }) => {
  await page.emulateMedia({ forcedColors: 'active' });
  await page.goto('contacts.html');
  expect(await page.evaluate(() => matchMedia('(forced-colors: active)').matches)).toBe(true);
  await page.keyboard.press('Tab');
  for (const selector of ['#name', '#email', '#message', '#contact-form button[type="submit"]']) {
    const control = page.locator(selector);
    await control.focus();
    await expect(control).toBeFocused();
    const style = await control.evaluate(element => {
      const css = getComputedStyle(element);
      return { borderWidth: parseFloat(css.borderTopWidth), borderStyle: css.borderTopStyle, borderColor: css.borderTopColor, background: css.backgroundColor, outlineWidth: parseFloat(css.outlineWidth), outlineStyle: css.outlineStyle, outlineColor: css.outlineColor };
    });
    expect(style.borderWidth, selector).toBeGreaterThanOrEqual(1);
    expect(style.borderStyle, selector).not.toBe('none');
    expect(style.borderColor, selector).not.toBe(style.background);
    expect(style.outlineWidth, selector).toBeGreaterThanOrEqual(2);
    expect(style.outlineStyle, selector).not.toBe('none');
    expect(style.outlineColor, selector).not.toBe(style.background);
  }
});
