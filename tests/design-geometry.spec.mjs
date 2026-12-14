import { test, expect } from '@playwright/test';
import { designGeometry, settlePage } from './helpers.mjs';

async function expectFrames(page, selector, dimensions) {
  const frames = page.locator(selector);
  expect(await frames.count(), selector).toBeGreaterThan(0);
  for (const frame of await frames.all()) {
    const bounds = await frame.boundingBox();
    const image = await frame.locator('img').boundingBox();
    expect(bounds, selector).not.toBeNull();
    expect(image, selector).not.toBeNull();
    expect(Math.abs(bounds.width - dimensions[0]), `${selector}: design width`).toBeLessThanOrEqual(1);
    expect(Math.abs(bounds.height - dimensions[1]), `${selector}: design height`).toBeLessThanOrEqual(1);
    for (const axis of ['x', 'y', 'width', 'height']) {
      expect(Math.abs(image[axis] - bounds[axis]), `${selector}: image fills its frame (${axis})`).toBeLessThanOrEqual(1);
    }
  }
}

async function expectGap(page, first, second, pixels) {
  const before = await page.locator(first).boundingBox();
  const after = await page.locator(second).boundingBox();
  expect(Math.abs(after.y - before.y - before.height - pixels), `${first} → ${second}: design section gap`).toBeLessThanOrEqual(1);
}

for (const reference of designGeometry) {
  test(`supplied Figma photo frames and section gaps at ${reference.width}px`, async ({ page }) => {
    await page.setViewportSize({ width: reference.width, height: 900 });
    await page.goto('index.html');
    await settlePage(page);
    await expectFrames(page, '.home-hero__photo', reference.hero);
    await expectFrames(page, '.project-grid--home .project-card__photo', reference.featured);
    await expectGap(page, '.home-hero', '.featured', reference.sectionGap);
    await expectGap(page, '.featured', '.approach', reference.sectionGap);
    await page.goto('projects.html');
    await settlePage(page);
    await expectFrames(page, '.project-card__photo', reference.catalog);
    // Both photographs of every object are checked, including the portrait
    // Mairea interior and the differently proportioned Farnsworth detail.
    for (const [slug, detail] of Object.entries(reference.details)) {
      await page.goto(`${slug}.html`);
      await settlePage(page);
      await expectFrames(page, '.project-hero', reference.project);
      await expectFrames(page, '.project-detail', detail.size);
      await expectGap(page, '.project-hero', '.project-facts', reference.sectionGap);
      await expectGap(page, '.project-facts', '.project-story', reference.sectionGap);
    }
  });
}
