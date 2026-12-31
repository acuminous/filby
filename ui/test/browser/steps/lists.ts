import { type Page, expect } from '@playwright/test';

import { cellAt } from '../support/cells.js';
import type { Direction, SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const BETWEEN = ' · ';
const LISTED = /(^| )array( |$)/;

export default library()
  .then('$SheetCell lists\n$ListValues', async ({ page }, cell: SheetCell, values: string[]) => {
    await expect(await cellAt(page, cell), `The list in the ${cell.field} of ${cell.key}`).toHaveText(values.join(BETWEEN));
  })
  .then('$SheetCell is an empty list', async ({ page }, cell: SheetCell) => {
    const found = await cellAt(page, cell);
    await expect(found, `The ${cell.field} of ${cell.key}`).toHaveClass(LISTED);
    await expect(found, `The values in the ${cell.field} of ${cell.key}`).toHaveText('');
  })
  .then('the bar above the sheet lists\n$ListValues', async ({ page }, values: string[]) => {
    await expect(blocks(page, 'Selected cell'), 'The values in the bar above the sheet').toHaveText(values);
  })
  .then('it lists what is in force\n$ListValues', async ({ page }, values: string[]) => {
    await expect(blocks(page, 'Value in force'), 'The values in force in the bar above the sheet').toHaveText(values);
  })
  .then('the bar above the sheet shows an empty list', async ({ page }) => {
    await expect(symbol(page), 'The symbol of a list in the bar above the sheet').toBeVisible();
    await expect(blocks(page, 'Selected cell'), 'The values in the bar above the sheet').toHaveCount(0);
  })
  .then('the bar above the sheet shows no list', async ({ page }) => {
    await expect(symbol(page), 'The symbol of a list in the bar above the sheet').toHaveCount(0);
  })
  .given('she has opened the list of $SheetCell', open)
  .when('she opens the list of $SheetCell', open)
  .given('she has set $SheetCell to NULL', async ({ page }, cell: SheetCell) => {
    await (await cellAt(page, cell)).click();
    await page.keyboard.press('Delete');
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).not.toHaveClass(LISTED);
  })
  .then('she can add the values\n$EnumValues', async ({ page }, values: string[]) => {
    await expect(box(page).getByRole('group', { name: 'Add' }).getByRole('button'), 'The values the list offers').toHaveText(values);
  })
  .given('she has added $EnumValue to the list', add)
  .when('she adds $EnumValue to the list', add)
  .given('she has added the name $KnownName to the list', addName)
  .when('she adds the name $KnownName to the list', addName)
  .when('she changes the $Position name to $KnownName', async ({ page }, position: number, name: string) => {
    await box(page).getByLabel(`Value ${position + 1}`, { exact: true }).fill(name);
  })
  .when('she changes the $Position value to $EnumValue', async ({ page }, position: number, value: string) => {
    await box(page).getByLabel(`Value ${position + 1}`, { exact: true }).selectOption(value);
  })
  .given('she has gone to the $Position value', async ({ page }, position: number) => {
    await box(page).getByLabel(`Value ${position + 1}`, { exact: true }).focus();
  })
  .given('she has moved the $Position value $Direction', move)
  .when('she moves the $Position value $Direction', move)
  .given('she has removed the $Position value', remove)
  .when('she removes the $Position value', remove)
  .given('she has chosen NULL in place of the list', chooseNull)
  .when('she chooses NULL in place of the list', chooseNull)
  .when('she chooses a list in place of NULL', async ({ page }) => {
    await box(page).getByRole('radio', { name: 'List' }).check();
  })
  .given('she has finished the list', finish)
  .when('she finishes the list', finish)
  .when('she tries to finish the list', async ({ page }) => {
    await box(page).getByRole('button', { name: 'Done', exact: true }).click();
  })
  .given('she has cancelled the list', cancel)
  .when('she cancels the list', cancel)
  .then('the list is refused', async ({ page }) => {
    await expect(box(page).getByRole('alert'), 'Why the list was refused').toBeVisible();
  });

async function open({ page }: Context, cell: SheetCell) {
  await (await cellAt(page, cell)).click();
  await page.keyboard.press('F2');
  await expect(box(page), 'The box that edits the list').toBeVisible();
}

async function add({ page }: Context, value: string) {
  await box(page).getByRole('group', { name: 'Add' }).getByRole('button', { name: value, exact: true }).click();
}

async function addName({ page }: Context, name: string) {
  await box(page).getByLabel('New value', { exact: true }).fill(name);
  await box(page).getByRole('button', { name: 'Add', exact: true }).click();
}

async function move({ page }: Context, position: number, direction: Direction) {
  await box(page).getByRole('button', { name: `Move value ${position + 1} ${direction}`, exact: true }).click();
}

async function remove({ page }: Context, position: number) {
  await box(page).getByRole('button', { name: `Remove value ${position + 1}`, exact: true }).click();
}

async function chooseNull({ page }: Context) {
  await box(page).getByRole('radio', { name: 'NULL' }).check();
}

async function finish({ page }: Context) {
  await box(page).getByRole('button', { name: 'Done', exact: true }).click();
  await expect(box(page), 'The box that edits the list').toHaveCount(0);
}

async function cancel({ page }: Context) {
  await box(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  await expect(box(page), 'The box that edits the list').toHaveCount(0);
}

function box(page: Page) {
  return page.locator('dialog.sheet-list-box');
}

function blocks(page: Page, name: string) {
  return page.getByRole('status', { name }).locator('.sheet-block');
}

function symbol(page: Page) {
  return page.getByRole('status', { name: 'Selected cell' }).locator('.sheet-blocks');
}
