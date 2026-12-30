import { type Page, expect } from '@playwright/test';

import { numberOf, rowOf, rowsWith, sheet } from '../support/cells.js';
import type { RowMark } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const BAR = 3;
const MARKS = { added: 'Added', changed: 'Changed', deleted: 'Deleted' };

export default library()
  .when('she adds a row', async ({ page }) => {
    await tool(page, 'Add row').click();
  })
  .given('she has added a row beneath $RowKey', addBeneath)
  .given('she has added a row for $RowKey beneath $RowKey', async (context, key: string, above: string) => {
    await addBeneath(context, above);
    await context.page.keyboard.type(key);
    await context.page.keyboard.press('Enter');
    await expect(rowsWith(context.page, key), `The rows with the key ${key}`).toHaveCount(1);
  })
  .when('she copies the row', async ({ page }) => {
    await tool(page, 'Copy row').click();
  })
  .given('she has copied the row of $RowKey', async ({ page }, key: string) => {
    await rowsWith(page, key).click();
    await tool(page, 'Copy row').click();
    await expect(rowsWith(page, key), `The rows with the key ${key}`).toHaveCount(2);
  })
  .when('she copies row $RowNumber', async ({ page }, row: number) => {
    await numbered(page, row).click();
    await tool(page, 'Copy row').click();
  })
  .when('she deletes the row', async ({ page }) => {
    await tool(page, 'Delete row').click();
  })
  .given('she has deleted the row of $RowKey', async ({ page }, key: string) => {
    await rowsWith(page, key).click();
    await tool(page, 'Delete row').click();
    await expect(markOf(page, await rowOf(page, key)), `The mark beside the row of ${key}`).toHaveAccessibleName(MARKS.deleted);
  })
  .given('she has deleted row $RowNumber', async ({ page }, row: number) => {
    await numbered(page, row).click();
    await tool(page, 'Delete row').click();
    await expect(markOf(page, row - 1), `The mark beside row ${row}`).toHaveAccessibleName(MARKS.deleted);
  })
  .then('she cannot delete the row', async ({ page }) => {
    await expect(tool(page, 'Delete row'), 'The way to delete a row').toBeDisabled();
  })
  .when('she selects the row of $RowKey', async ({ page }, key: string) => {
    await (await numberOf(page, key)).click();
  })
  .when('she selects the whole sheet', async ({ page }) => {
    await sheet(page).getByRole('button', { name: 'Select all', exact: true }).click();
  })
  .when('she reverts what she has selected', async ({ page }) => {
    await tool(page, 'Revert').click();
  })
  .then('she can revert', async ({ page }) => {
    await expect(tool(page, 'Revert'), 'The way to revert').toBeEnabled();
  })
  .then('she cannot revert', async ({ page }) => {
    await expect(tool(page, 'Revert'), 'The way to revert').toBeDisabled();
  })
  .when('she undoes her last change', async ({ page }) => {
    await tool(page, 'Undo').click();
  })
  .when('she redoes it', async ({ page }) => {
    await tool(page, 'Redo').click();
  })
  .given('she has chosen to see changed rows only', async ({ page }) => {
    await page.getByRole('switch', { name: 'Changed rows only' }).check();
  })
  .when('she chooses to see every row', async ({ page }) => {
    await page.getByRole('switch', { name: 'Changed rows only' }).uncheck();
  })
  .given('she has scrolled to the end of the sheet', async ({ page }) => {
    await page.locator('.sheet-scroller').evaluate((element: HTMLElement) => element.scrollTo({ top: element.scrollHeight }));
    await expect(numbered(page, 1), 'The number of row 1').not.toBeInViewport();
  })
  .then('the row of $RowKey is marked as $RowMark', async ({ page }, key: string, mark: RowMark) => {
    await expect(markOf(page, await rowOf(page, key)), `The mark beside the row of ${key}`).toHaveAccessibleName(MARKS[mark]);
  })
  .then('the row of $RowKey is marked as $RowMark, with $Bars', async ({ page }, key: string, mark: RowMark, bars: number) => {
    const found = markOf(page, await rowOf(page, key));
    await expect(found, `The mark beside the row of ${key}`).toHaveAccessibleName(MARKS[mark]);
    const width = () => found.evaluate((element) => element.getBoundingClientRect().width);
    await expect.poll(width, { message: `The width of the mark beside the row of ${key}, where one bar is ${BAR} pixels` }).toBe(bars === 1 ? BAR : BAR * 2 + 2);
  })
  .then('the row of $RowKey is not marked', async ({ page }, key: string) => {
    await expect(markOf(page, await rowOf(page, key)), `The mark beside the row of ${key}`).toHaveCount(0);
  })
  .then('the row of $RowKey is struck through', async ({ page }, key: string) => {
    await expect(markOf(page, await rowOf(page, key)), `The mark beside the row of ${key}`).toHaveAccessibleName(MARKS.deleted);
    await expect(rowsWith(page, key), `The key of the row of ${key}`).toHaveCSS('text-decoration-line', 'line-through');
  })
  .then('the row of $RowKey is beneath the row of $RowKey', async ({ page }, lower: string, upper: string) => {
    const gap = async () => (await rowOf(page, lower)) - (await rowOf(page, upper));
    await expect.poll(gap, { message: `How many rows the row of ${lower} is beneath the row of ${upper}` }).toBe(1);
  })
  .then('the sheet has no row for $RowKey', async ({ page }, key: string) => {
    await expect(sheet(page).locator('tbody th[data-r]').first(), 'The first row of the sheet').toBeVisible();
    await expect(rowsWith(page, key), `The rows with the key ${key}`).toHaveCount(0);
  })
  .then('both rows with the key $RowKey are marked as duplicates', async ({ page }, key: string) => {
    await expect(rowsWith(page, key), `The rows with the key ${key}`).toHaveCount(2);
    for (const each of await rowsWith(page, key).all()) await expect(each, `The key ${key}`).toHaveAttribute('aria-invalid', 'true');
  })
  .then('the row of $RowKey is not marked as a duplicate', async ({ page }, key: string) => {
    await expect(rowsWith(page, key), `The rows with the key ${key}`).toHaveCount(1);
    await expect(rowsWith(page, key), `The key ${key}`).not.toHaveAttribute('aria-invalid', 'true');
  })
  .then('she is on the $Field of row $RowNumber', async ({ page }, field: string, row: number) => {
    const column = await sheet(page).getByRole('columnheader', { name: field, exact: true }).getAttribute('data-c');
    await expect(sheet(page).locator('td.active'), 'The row of the cell she is on').toHaveAttribute('data-r', String(row - 1));
    await expect(sheet(page).locator('td.active'), 'The column of the cell she is on').toHaveAttribute('data-c', String(column));
  });

async function addBeneath({ page }: Context, above: string) {
  await rowsWith(page, above).click();
  const before = await sheet(page).getAttribute('aria-rowcount');
  await tool(page, 'Add row').click();
  await expect(sheet(page), 'The number of rows in the sheet').not.toHaveAttribute('aria-rowcount', String(before));
}

function tool(page: Page, name: string) {
  return page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name, exact: true });
}

function numbered(page: Page, row: number) {
  return sheet(page).locator(`tbody th[data-r="${row - 1}"]`);
}

function markOf(page: Page, position: number) {
  return sheet(page).locator(`tbody th[data-r="${position}"]`).getByRole('img');
}
