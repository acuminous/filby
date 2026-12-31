import { type Page, expect } from '@playwright/test';

import { cellAt } from '../support/cells.js';
import type { SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

export default library()
  .given('she has opened the JSON of $SheetCell', open)
  .when('she opens the JSON of $SheetCell', open)
  .then('the box holds the JSON\n$Json', async ({ page }, json: string) => {
    await expect(text(page), 'The JSON in the box').toHaveValue(json);
  })
  .given('she has written the JSON\n$Json', write)
  .when('she writes the JSON\n$Json', write)
  .given('she has finished the JSON', finish)
  .when('she finishes the JSON', finish)
  .given('she has tried to finish the JSON', tryToFinish)
  .when('she tries to finish the JSON', tryToFinish)
  .when('she cancels the JSON', async ({ page }) => {
    await box(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(box(page), 'The box that edits the JSON').toHaveCount(0);
  })
  .then('the JSON is refused', async ({ page }) => {
    await expect(box(page).getByRole('alert'), 'Why the JSON was refused').toBeVisible();
    await expect(text(page), 'The JSON in the box').toHaveAttribute('aria-invalid', 'true');
  })
  .then('she is told that $EntityName cannot be written, because $Field holds JSON', async ({ page }, entity: string, field: string) => {
    await expect(page.getByRole('main').getByRole('alert'), 'Why no change set was offered').toHaveText(`${entity} cannot be written. ${field} holds JSON.`);
  });

async function open({ page }: Context, cell: SheetCell) {
  await (await cellAt(page, cell)).click();
  await page.keyboard.press('F2');
  await expect(box(page), 'The box that edits the JSON').toBeVisible();
}

async function write({ page }: Context, json: string) {
  await text(page).fill(json);
}

async function finish(context: Context) {
  await tryToFinish(context);
  await expect(box(context.page), 'The box that edits the JSON').toHaveCount(0);
}

async function tryToFinish({ page }: Context) {
  await box(page).getByRole('button', { name: 'Done', exact: true }).click();
}

function box(page: Page) {
  return page.locator('dialog.sheet-box:not(.sheet-list-box)');
}

function text(page: Page) {
  return box(page).getByRole('textbox');
}
