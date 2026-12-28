import AxeBuilder from '@axe-core/playwright';
import { expect, test } from '@playwright/test';

import { PAGES } from '../../src/site.js';

const ADDRESSES = [...PAGES.map(({ path }) => path), '/not-a-page/'];

for (const address of ADDRESSES) {
  for (const width of [1440, 390]) {
    test(`${address} is clean at ${width}`, async ({ page, context, baseURL }) => {
      const problems = [];
      page.on('pageerror', (error) => problems.push(String(error)));
      page.on('request', (request) => {
        if (!request.url().startsWith(baseURL) && !request.url().startsWith('data:')) problems.push(`outside request: ${request.url()}`);
      });
      page.on('response', (response) => {
        if (response.status() >= 400 && response.request().resourceType() !== 'document') problems.push(`${response.status()}: ${response.url()}`);
      });
      await page.setViewportSize({ width, height: 900 });
      await page.goto(address, { waitUntil: 'networkidle' });
      expect(problems).toEqual([]);
      expect(await context.cookies()).toEqual([]);

      const { violations } = await new AxeBuilder({ page }).withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa']).analyze();
      expect(violations.flatMap(({ id, nodes }) => nodes.map(({ target, any }) => `${id}: ${target} ${any[0]?.message ?? ''}`))).toEqual([]);
    });
  }

  test(`${address} has no broken links`, async ({ page, request }) => {
    await page.goto(address);
    const links = await page.locator('a[href^="/"]').evaluateAll((anchors) => [...new Set(anchors.map((anchor) => anchor.getAttribute('href')))]);
    expect(links.length).toBeGreaterThan(2);
    for (const link of links) expect((await request.get(link)).status(), link).toBe(200);
  });
}

for (const width of [390, 360, 320]) {
  test(`the home page pictures fit inside their boxes at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await page.goto('/');
    await page.evaluate(() => document.fonts.ready);
    const spilled = await page.evaluate(() => {
      const right = (element) => {
        const range = document.createRange();
        range.selectNodeContents(element);
        return Math.max(element.getBoundingClientRect().right, range.getBoundingClientRect().right);
      };
      const within = (inner, outer) => [...document.querySelectorAll(inner)].filter((element) => right(element) > element.closest(outer).getBoundingClientRect().right - 2).map((element) => `${inner} ${element.textContent}`);
      return [...within('.stage h3, .stage p', '.stage'), ...within('.stage', 'section'), ...within('.lane, .picked, .track, output', '.timeline')];
    });
    expect(spilled).toEqual([]);
  });
}
