import { type Page, expect } from '@playwright/test';

import { cellAt, numberOf, sheet } from '../support/cells.js';
import type { SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { type Context, tabWidthsOf } from '../support/world.js';

export default library()
  .given('she has checked the sheet', check)
  .when('she checks the sheet', check)
  .then('the sheet reports no failures', async ({ page }) => {
    await expect(page.getByRole('status', { name: 'Checked', exact: true }), 'What Check found').toHaveText('0 failures');
  })
  .then('nothing is marked as failing', async ({ page }) => {
    await expect(sheet(page).locator('tbody th[data-r]').first(), 'The first row of the sheet').toBeVisible();
    await expect(sheet(page).locator('[aria-invalid="true"]'), 'The cells and rows marked as failing').toHaveCount(0);
    await expect(failures(page), 'The failures').toHaveCount(0);
  })
  .then('$SheetCell is not marked as failing', async ({ page }, cell: SheetCell) => {
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).not.toHaveAttribute('aria-invalid', 'true');
  })
  .then('the $Field of row $RowNumber is marked as failing', async ({ page }, field: string, row: number) => {
    await expect(await cellIn(page, field, row), `The ${field} of row ${row}`).toHaveAttribute('aria-invalid', 'true');
  })
  .then('row $RowNumber is marked as failing', async ({ page }, row: number) => {
    await expect(numbered(page, row), `The number of row ${row}`).toHaveAttribute('aria-invalid', 'true');
  })
  .then('the row of $RowKey is marked as failing', async ({ page }, key: string) => {
    await expect(await numberOf(page, key), `The number of the row of ${key}`).toHaveAttribute('aria-invalid', 'true');
  })
  .then('row $RowNumber is not marked as failing', async ({ page }, row: number) => {
    await expect(numbered(page, row), `The number of row ${row}`).toBeVisible();
    await expect(numbered(page, row), `The number of row ${row}`).not.toHaveAttribute('aria-invalid', 'true');
  })
  .then('she is on failure $FailureNumber', async ({ page }, position: string) => {
    await expect(counted(page), 'The failure she is on and the number of failures').toHaveText(position);
  })
  .then(['the sheet counts $Count failures', 'the sheet counts $Count failure'], async ({ page }, count: number) => {
    await expect(counted(page), 'The number of failures').toHaveText(`${count} ${count === 1 ? 'failure' : 'failures'}`);
  })
  .then('the reason given is $Reason', async ({ page }, reason: string) => {
    await expect(failures(page).getByRole('status', { name: 'Failure', exact: true }), 'The reason for the failure she is on').toHaveText(reason);
  })
  .when('she follows the reason given', async ({ page }) => {
    await failures(page).getByRole('status', { name: 'Failure', exact: true }).getByRole('link').click();
  })
  .when('she goes to the next failure', async ({ page }) => {
    await failures(page).getByRole('button', { name: 'Next failure', exact: true }).click();
  })
  .when('she goes to the failure before', async ({ page }) => {
    await failures(page).getByRole('button', { name: 'Previous failure', exact: true }).click();
  })
  .given('she has changed the $Field of row $RowNumber to $CellText', changeIn)
  .when('she changes the $Field of row $RowNumber to $CellText', changeIn)
  .when('she selects the $Field of row $RowNumber', async ({ page }, field: string, row: number) => {
    await (await cellIn(page, field, row)).click();
  })
  .then('$EntityName is marked as failing', async ({ page }, name: string) => {
    await expect(markOn(page, name), `The mark for failures on the tab ${name}`).toBeVisible();
  })
  .then('the tab of $EntityName is as wide as it was before she checked', async ({ page, world }, name: string) => {
    const before = tabWidthsOf(world)[name];
    await expect.poll(() => widthOf(page, name), { message: `The width of the tab ${name}, which was ${before} before she checked` }).toBe(before);
  })
  .then('$EntityName is not marked as failing', async ({ page }, name: string) => {
    await expect(tab(page, name), `The tab ${name}`).toBeVisible();
    await expect(markOn(page, name), `The mark for failures on the tab ${name}`).toHaveCount(0);
  });

async function check({ page, world }: Context) {
  const names = await page.getByRole('tablist', { name: 'Entities' }).getByRole('tab').allTextContents();
  world.tabWidths = Object.fromEntries(await Promise.all(names.map(async (name) => [name, await widthOf(page, name)] as const)));
  const tool = page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Check', exact: true });
  await tool.click();
  await expect(tool, 'The way to check the sheet').toBeEnabled();
  await expect(failures(page).or(page.getByRole('status', { name: 'Checked', exact: true })), 'What Check found').toBeVisible();
}

async function changeIn({ page }: Context, field: string, row: number, text: string) {
  const cell = await cellIn(page, field, row);
  await cell.click();
  await page.keyboard.type(text);
  await page.keyboard.press('Enter');
  await expect(cell, `The ${field} of row ${row}`).toHaveText(text);
}

async function cellIn(page: Page, field: string, row: number) {
  const column = await sheet(page).getByRole('columnheader', { name: field, exact: true }).getAttribute('data-c');
  return sheet(page).locator(`td[data-r="${row - 1}"][data-c="${column}"]`);
}

function numbered(page: Page, row: number) {
  return sheet(page).locator(`tbody th[data-r="${row - 1}"]`);
}

function failures(page: Page) {
  return page.getByRole('tabpanel').getByRole('group', { name: 'Failures', exact: true });
}

function counted(page: Page) {
  return failures(page).getByRole('status', { name: 'Failing', exact: true });
}

function markOn(page: Page, name: string) {
  return tab(page, name).getByRole('img', { name: 'Has failures' });
}

function tab(page: Page, name: string) {
  return page.getByRole('tablist', { name: 'Entities' }).getByRole('tab', { name: new RegExp(`^${name}( Has changes| Has failures)?$`) });
}

async function widthOf(page: Page, name: string) {
  return (await tab(page, name).boundingBox())?.width;
}
