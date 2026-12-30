import { type Page, expect } from '@playwright/test';

import { cellAt, rowOf, sheet } from '../support/cells.js';
import type { Shade, SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const SHADES = { grey: /(^| )grey( |$)/, dark: /(^| )typed( |$)/ };

export default library()
  .given('she has selected $SheetCell', select)
  .when('she selects $SheetCell', select)
  .when('she selects from $SheetCell to $SheetCell', async ({ page }, from: SheetCell, to: SheetCell) => {
    await (await cellAt(page, from)).click();
    await (await cellAt(page, to)).click({ modifiers: ['Shift'] });
  })
  .when('she double clicks $SheetCell', async ({ page }, cell: SheetCell) => {
    await (await cellAt(page, cell)).dblclick();
  })
  .when('she types $CellText', async ({ page }, text: string) => {
    await page.keyboard.type(text);
  })
  .when('she presses $Key', async ({ page }, key: string) => {
    await page.keyboard.press(key);
  })
  .when('she deletes what the cell holds', async ({ page }) => {
    await page.keyboard.press('ControlOrMeta+A');
    await page.keyboard.press('Backspace');
  })
  .when('she clears the cells she has selected', async ({ page }) => {
    await page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Clear', exact: true }).click();
  })
  .given('she has changed $SheetCell to $CellText', change)
  .when('she changes $SheetCell to $CellText', change)
  .when('she chooses $EnumValue from the values offered', async ({ page }, value: string) => {
    await offered(page).getByRole('option', { name: value, exact: true }).click();
  })
  .then('$SheetCell reads $CellText', async ({ page }, cell: SheetCell, text: string) => {
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).toHaveText(text);
  })
  .then('$SheetCell has the lines\n$Lines', async ({ page }, cell: SheetCell, lines: string[]) => {
    const found = await cellAt(page, cell);
    await expect.poll(() => found.innerText(), { message: `The lines of the ${cell.field} of ${cell.key}` }).toBe(lines.join('\n'));
  })
  .then('$SheetCell is blank', async ({ page }, cell: SheetCell) => {
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).toHaveText('');
  })
  .then('$SheetCell is $Shade', async ({ page }, cell: SheetCell, shade: Shade) => {
    await expect(await cellAt(page, cell), `The shade of the ${cell.field} of ${cell.key}`).toHaveClass(SHADES[shade]);
  })
  .then('she is on $SheetCell', async ({ page }, cell: SheetCell) => {
    await expect(editor(page), 'The text being edited').toHaveCount(0);
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).toHaveClass(/(^| )active( |$)/);
  })
  .then('the row of $RowKey is taller than the row of $RowKey', async ({ page }, taller: string, shorter: string) => {
    const excess = async () => (await heightOf(page, taller)) - (await heightOf(page, shorter));
    await expect.poll(excess, { message: `How much taller the row of ${taller} is than the row of ${shorter}` }).toBeGreaterThan(1);
  })
  .then('the bar above the sheet shows $CellText', async ({ page }, text: string) => {
    await expect(page.getByRole('status', { name: 'Selected cell' }), 'The value in the bar above the sheet').toHaveText(text);
  })
  .then('it shows that $CellText is in force', async ({ page }, text: string) => {
    await expect(page.getByRole('status', { name: 'Value in force' }), 'The value in force in the bar above the sheet').toHaveText(text);
  })
  .then('nothing is being edited', async ({ page }) => {
    await expect(sheet(page), 'The sheet').toBeFocused();
    await expect(editor(page), 'The text being edited').toHaveCount(0);
  })
  .then('what she typed is refused', async ({ page }) => {
    await expect(editor(page), 'The text being edited').toBeFocused();
    await expect(editor(page), 'The text being edited').toHaveAttribute('aria-invalid', 'true');
  })
  .then('she is offered the values\n$EnumValues', async ({ page }, values: string[]) => {
    await expect(offered(page).getByRole('option'), 'The values the cell offers').toHaveText(values);
  });

async function select({ page }: Context, cell: SheetCell) {
  await (await cellAt(page, cell)).click();
}

async function change(context: Context, cell: SheetCell, text: string) {
  await select(context, cell);
  await context.page.keyboard.type(text);
  await context.page.keyboard.press('Enter');
  await expect(await cellAt(context.page, cell), `The ${cell.field} of ${cell.key}`).toHaveText(text);
}

function editor(page: Page) {
  return page.getByRole('tabpanel').getByRole('textbox', { name: /^Edit / });
}

function offered(page: Page) {
  return page.getByRole('tabpanel').getByRole('listbox');
}

async function heightOf(page: Page, key: string) {
  const box = await sheet(page).locator(`tbody th[data-r="${await rowOf(page, key)}"]`).boundingBox();
  return box?.height ?? 0;
}
