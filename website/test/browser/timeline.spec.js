import { expect, test } from '@playwright/test';

const PLAY = 'Play through the dates';

const open = async (page, time = '2026-12-28T12:00:00Z') => {
  await page.clock.install({ time: new Date(time) });
  await page.goto('/');
};
const when = (page) => page.locator('#when');
const question = (page, name) => page.getByRole('button', { name: new RegExp(`^${name}`) });
const slider = (page) => page.getByRole('slider', { name: 'Choose a date' });

test('starts on today and does not play', async ({ page }) => {
  await open(page);
  await expect(when(page)).toHaveText('28 December 2026');
  await expect(question(page, 'Website')).toHaveAttribute('aria-pressed', 'true');
  await page.clock.runFor(2000);
  await expect(when(page)).toHaveText('28 December 2026');
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '28 December 2026: Extra, 50 GB, Any student');
});

for (const year of [2028, 2030]) {
  test(`dates follow the visitor's clock in ${year}`, async ({ page }) => {
    await open(page, `${year}-12-28T12:00:00Z`);
    await expect(when(page)).toHaveText(`28 December ${year}`);
    await expect(page.locator('.years i')).toHaveText([String(year), String(year + 1)]);
    await expect(question(page, 'Product')).toContainText('What’s coming on 1 March?');
  });
}

test('Marketing compares two years', async ({ page }) => {
  await open(page);
  await question(page, 'Marketing').click();
  await expect(when(page)).toHaveText('2025 and 2026');
  await expect(page.locator('.cursor:visible')).toHaveCount(2);
  await expect(slider(page)).toHaveAttribute('aria-valuetext', '2025 and 2026: Not offered, Extra, 20 GB, 50 GB, Ages 18 to 24, Any student');
});

test('Product shows what is coming', async ({ page }) => {
  await open(page);
  await expect(question(page, 'Product')).toContainText('What’s coming on 1 March?');
  await question(page, 'Product').click();
  await expect(when(page)).toHaveText('1 March 2027');
});

test('play runs to the end and stops', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: PLAY }).click();
  await expect(page.getByRole('button', { name: 'Pause' })).toBeVisible();
  await page.clock.runFor(10000);
  await expect(when(page)).toHaveText('30 September 2027');
  await expect(page.getByRole('button', { name: PLAY })).toBeVisible();
});

test('pressing a question stops play', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: PLAY }).click();
  await page.clock.runFor(500);
  await question(page, 'Product').click();
  await expect(page.getByRole('button', { name: PLAY })).toBeVisible();
  await page.clock.runFor(1000);
  await expect(when(page)).toHaveText('1 March 2027');
});

test('dragging the slider stops play', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: PLAY }).click();
  await page.clock.runFor(500);
  await slider(page).fill('100');
  await expect(page.getByRole('button', { name: PLAY })).toBeVisible();
  await page.clock.runFor(1000);
  await expect(when(page)).toHaveText('9 January 2026');
});

test('play moves a month at a time for reduced motion', async ({ page }) => {
  await page.emulateMedia({ reducedMotion: 'reduce' });
  await open(page);
  await page.getByRole('button', { name: PLAY }).click();
  for (let step = 0; step < 4; step++) {
    await page.clock.runFor(400);
    await expect(when(page)).toHaveText(/^1 /);
  }
});

test('works from the keyboard', async ({ page, browserName }) => {
  await open(page);
  const tab = browserName === 'webkit' ? 'Alt+Tab' : 'Tab';
  await question(page, 'Marketing').focus();
  for (const control of [question(page, 'Website'), question(page, 'Product'), page.getByRole('button', { name: PLAY }), slider(page)]) {
    await page.keyboard.press(tab);
    await expect(control).toBeFocused();
    expect(await control.evaluate((element) => getComputedStyle(element).outlineStyle)).not.toBe('none');
  }
  await page.keyboard.press('ArrowRight');
  await expect(when(page)).toHaveText('29 December 2026');
});

test('reads without JavaScript', async ({ browser }) => {
  const context = await browser.newContext({ javaScriptEnabled: false });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('heading', { level: 1 })).toBeVisible();
  await expect(page.locator('.lane .on')).toHaveText(['Extra', '50 GB', 'Any student']);
  await expect(page.locator('.faqs p')).toHaveCount(8);
  for (const answer of await page.locator('.faqs p').all()) await expect(answer).toBeVisible();
  await context.close();
});

test('the slider agrees with the date after going back', async ({ page }) => {
  await open(page);
  await slider(page).fill('100');
  await page.locator('.next').click();
  await expect(page).toHaveURL('/what-it-solves/');
  await page.goBack();
  await expect(when(page)).toHaveText('28 December 2026');
  await expect(slider(page)).toHaveValue('453');
});

test('holding the slider stops play before it moves', async ({ page }) => {
  await open(page);
  await page.getByRole('button', { name: PLAY }).click();
  await page.clock.runFor(500);
  await slider(page).dispatchEvent('pointerdown');
  await expect(page.getByRole('button', { name: PLAY })).toBeVisible({ timeout: 500 });
  await expect(when(page)).not.toHaveText('30 September 2027');
});

test('the date is not announced while it plays', async ({ page }) => {
  await open(page);
  await expect(when(page)).toHaveAttribute('aria-live', 'off');
});

test('high contrast mode still shows what is selected', async ({ page, browserName }) => {
  test.skip(browserName !== 'chromium', 'only Chromium emulates forced colours');
  await page.emulateMedia({ forcedColors: 'active' });
  await open(page);
  const corner = async (locator) => {
    await locator.scrollIntoViewIfNeeded();
    const { x, y, width, height } = await locator.boundingBox();
    return (await page.screenshot({ clip: { x: x + width - 24, y: y + height / 2, width: 4, height: 4 } })).toString('base64');
  };
  expect(await corner(question(page, 'Website'))).not.toBe(await corner(question(page, 'Product')));
  expect(await corner(page.locator('.value.on').first())).not.toBe(await corner(page.locator('.value:not(.on)').first()));
});

for (const width of [320, 360, 390, 1000, 1024]) {
  test(`every timeline value is readable at ${width}`, async ({ page }) => {
    await page.setViewportSize({ width, height: 900 });
    await open(page);
    await page.evaluate(() => document.fonts.ready);
    const clipped = await page.locator('.value').evaluateAll((values) => values.filter((value) => value.scrollWidth > value.clientWidth || value.scrollHeight > value.clientHeight).map((value) => value.textContent));
    expect(clipped).toEqual([]);
  });
}
