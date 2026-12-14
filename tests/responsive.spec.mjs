import { test, expect } from '@playwright/test';
import { pages, widths, designGeometry, settlePage, expectNoOverflow, expectDesignGutters, watchHealth, expectHealthy, capture } from './helpers.mjs';

for (const width of widths) {
  for (const route of pages) {
    test(`${route} at ${width}px: direct URL, layout and resources`, async ({ page }, testInfo) => {
      await page.setViewportSize({ width, height: 900 });
      const issues = watchHealth(page);
      const response = await page.goto(route, { waitUntil: 'load' });
      expect(response.status()).toBe(200);
      await expect(page).toHaveURL(new RegExp(`${route.replace('.', '\\.')}$(?:)`));
      await expect(page).toHaveTitle(/КОНТУР|KONTUR/);
      await expect(page.getByRole('main')).toBeVisible();
      await expect(page.getByRole('heading', { level: 1 })).toHaveCount(1);
      await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
      await settlePage(page);
      await expectNoOverflow(page);
      const reference = designGeometry.find(item => item.width === width);
      if (reference) await expectDesignGutters(page, reference);
      await expectHealthy(page, issues);
      await capture(page, testInfo, route.replace('.html', ''), width);
    });
  }
}
