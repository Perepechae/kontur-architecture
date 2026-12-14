import AxeBuilder from '@axe-core/playwright';
import { test, expect } from '@playwright/test';
import { pages, settlePage } from './helpers.mjs';

for (const width of [1440, 390]) {
  for (const route of pages) {
    test(`${route} at ${width}px: automated WCAG 2.2 AA audit`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      await page.goto(route);
      await settlePage(page);
      const results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']).analyze();
      await testInfo.attach('axe-results', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
      expect(results.violations).toEqual([]);
    });
  }
}

test('mobile menu and validation errors expose accessible names and relationships', async ({ page }, testInfo) => {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto('contacts.html');
  await page.getByRole('button', { name: 'Проверить заявку', exact: true }).click();
  let results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  await testInfo.attach('axe-errors', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
  expect(results.violations).toEqual([]);
  await page.getByRole('button', { name: 'Меню', exact: true }).click();
  results = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21aa', 'wcag22aa']).analyze();
  await testInfo.attach('axe-menu', { body: JSON.stringify(results, null, 2), contentType: 'application/json' });
  expect(results.violations).toEqual([]);
});
