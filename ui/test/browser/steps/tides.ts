import { expect } from '@playwright/test';

import { rowsWith, sheet } from '../support/cells.js';
import { library } from '../support/library.js';

export default library()
  .given('she is entering a tide for $Beach', async ({ page }, beach: string) => {
    await page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Add row', exact: true }).click();
    await page.keyboard.type(beach);
    await page.keyboard.press('Tab');
    await expect(rowsWith(page, beach), `The rows for ${beach}`).toHaveCount(1);
    await expect(sheet(page).locator('td.active'), 'The cell she is on').toHaveAttribute('data-c', '1');
  })
  .given('she has entered $TypedTime', async ({ page }, time: string) => {
    await page.keyboard.type(time);
    await page.keyboard.press('Enter');
    await expect(sheet(page).locator('td[data-c="1"]').filter({ hasText: time }), `The tide at ${time}`).toHaveCount(1);
  })
  .then('the sheet shows the whole of $ShownTime, offset included', async ({ page }, time: string) => {
    const cell = sheet(page).locator('td[data-c="1"]').filter({ hasText: time });
    await expect(cell, `The cell that reads ${time}`).toHaveCount(1);
    await expect.poll(() => cell.evaluate((element) => element.scrollWidth - element.clientWidth), { message: `How much of ${time} the column cuts off` }).toBeLessThanOrEqual(0);
  });
