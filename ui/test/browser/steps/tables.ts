import { type Page, expect } from '@playwright/test';

import { library } from '../library.js';

const rows = (page: Page) => page.locator('main table tbody tr');

function rowsWith(page: Page, cells: string) {
  return cells.split(' | ').reduce((found, cell) => found.filter({ has: page.getByText(cell, { exact: true }) }), rows(page));
}

export function rowFor(page: Page, name: string) {
  return rows(page).filter({ has: page.locator('.name').getByText(name, { exact: true }) });
}

export default library()
  .when('I click $text in the row for $name', async ({ page }, text, name) => {
    await rowFor(page, name).getByText(text, { exact: true }).click();
  })
  .then(/the table has (\d+) rows?/, async ({ page }, count) => {
    await expect(rows(page)).toHaveCount(Number(count));
  })
  .then('the table has a row with $cells', async ({ page }, cells) => {
    await expect(rowsWith(page, cells)).toHaveCount(1);
  })
  .then('the table has no row with $cells', async ({ page }, cells) => {
    await expect(rows(page).first()).toBeVisible();
    await expect(rowsWith(page, cells)).toHaveCount(0);
  });
