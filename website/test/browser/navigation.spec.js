import { expect, test } from '@playwright/test';

import { GITHUB, PAGES } from '../../src/site.js';

for (const { path, menu } of PAGES.slice(1)) {
  test(`the menu marks ${menu} as the current page`, async ({ page }) => {
    await page.goto(path);
    const current = page.locator('header [aria-current="page"]');
    await expect(current).toHaveCount(1);
    await expect(current).toHaveAttribute('href', path);
  });
}

test('the next bar leads through the site', async ({ page }) => {
  await page.goto('/');
  for (const { path } of PAGES.slice(1)) {
    await page.locator('.next').click();
    await expect(page).toHaveURL(path);
    expect(await page.evaluate(() => scrollY)).toBe(0);
  }
  await expect(page.locator('.next')).toHaveAttribute('href', GITHUB);
});

test('a mistyped nested address shows a working 404', async ({ page }) => {
  const response = await page.goto('/a/b/c');
  expect(response.status()).toBe(404);
  await expect(page.getByRole('heading', { name: 'Page not found' })).toBeVisible();
  await page.evaluate(() => document.fonts.ready);
  expect(await page.evaluate(() => [...document.fonts].some((font) => font.family.includes('Figtree') && font.status === 'loaded'))).toBe(true);
  await page.locator('header').getByRole('link', { name: 'How it works' }).click();
  await expect(page).toHaveURL('/how-it-works/');
});

for (const width of [1440, 1280, 1024, 820, 390, 320]) {
  test(`no page scrolls sideways at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    for (const { path } of PAGES) {
      await page.goto(path);
      expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBeLessThanOrEqual(width);
    }
  });
}
