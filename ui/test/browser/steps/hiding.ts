import { type Page, expect } from '@playwright/test';

import { sheet } from '../support/cells.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const COUNTED = ['the sheet reports $Count of $Count cells $Refused', 'the sheet reports $Count of $Count cell $Refused'];
const COLUMNS = ['$Count hidden column', '$Count hidden columns'];
const ROWS = ['$Count hidden row', '$Count hidden rows'];

export default library()
  .then(
    COUNTED.flatMap((counted) => COLUMNS.map((columns) => `${counted}, with ${columns}`)),
    async ({ page }, done: number, cells: number, refused: string, columns: number) => {
      await expect(report(page), `How many cells were ${refused}, and how many hidden columns were in the way`).toHaveText(`${done} of ${cellsOf(cells)} ${refused} · ${columnsOf(columns)}`);
    },
  )
  .then(
    COUNTED.flatMap((counted) => ROWS.map((rows) => `${counted}, with ${rows}`)),
    async ({ page }, done: number, cells: number, refused: string, rows: number) => {
      await expect(report(page), `How many cells were ${refused}, and how many hidden rows were in the way`).toHaveText(`${done} of ${cellsOf(cells)} ${refused} · ${rowsOf(rows)}`);
    },
  )
  .then(
    COUNTED.flatMap((counted) => COLUMNS.flatMap((columns) => ROWS.map((rows) => `${counted}, with ${columns} and ${rows}`))),
    async ({ page }, done: number, cells: number, refused: string, columns: number, rows: number) => {
      await expect(report(page), `How many cells were ${refused}, and how many hidden columns and rows were in the way`).toHaveText(`${done} of ${cellsOf(cells)} ${refused} · ${columnsOf(columns)} · ${rowsOf(rows)}`);
    },
  )
  .given('she has hidden the deleted rows', hideDeleted)
  .when('she hides the deleted rows', hideDeleted)
  .when('she shows the deleted rows', async ({ page }) => {
    await page.getByRole('button', { name: /^Show \d+ deleted rows?$/ }).click();
  })
  .then('she cannot hide the deleted rows', async ({ page }) => {
    await expect(sheet(page), 'The sheet').toBeVisible();
    await expect(page.getByRole('button', { name: /^Hide \d+ deleted rows?$/ }), 'The way to hide the deleted rows').toHaveCount(0);
  })
  .then(['$Count deleted rows are hidden', '$Count deleted row is hidden'], async ({ page }, count: number) => {
    await expect(page.getByRole('button', { name: /^Show \d+ deleted rows?$/ }), 'The way to show the deleted rows, which counts them').toHaveText(`Show ${count} ${count === 1 ? 'deleted row' : 'deleted rows'}`);
  })
  .then('no deleted row is hidden', async ({ page }) => {
    await expect(sheet(page), 'The sheet').toBeVisible();
    await expect(page.getByRole('button', { name: /^Show \d+ deleted rows?$/ }), 'The way to show the deleted rows').toHaveCount(0);
  });

async function hideDeleted({ page }: Context) {
  await page.getByRole('button', { name: /^Hide \d+ deleted rows?$/ }).click();
}

function report(page: Page) {
  return page.getByRole('status', { name: 'Refused', exact: true });
}

function cellsOf(count: number) {
  return `${count} ${count === 1 ? 'cell' : 'cells'}`;
}

function columnsOf(count: number) {
  return `${count} ${count === 1 ? 'hidden column' : 'hidden columns'}`;
}

function rowsOf(count: number) {
  return `${count} ${count === 1 ? 'hidden row' : 'hidden rows'}`;
}
