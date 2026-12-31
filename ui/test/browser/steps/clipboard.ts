import { type Page, expect } from '@playwright/test';

import { cellAt } from '../support/cells.js';
import { asSpreadsheetWrites, cellsIn, paste, take } from '../support/clipboard.js';
import type { Cells, SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { clipboardOf } from '../support/world.js';

export default library()
  .given('she has copied these cells from a spreadsheet\n$Cells', async ({ world }, cells: Cells) => {
    world.clipboard = asSpreadsheetWrites(cells);
  })
  .given('she has copied a cell from a spreadsheet with the lines\n$Lines', async ({ world }, lines: string[]) => {
    world.clipboard = asSpreadsheetWrites([[lines.join('\n')]]);
  })
  .given('she has copied $UnwantedText from a spreadsheet', async ({ world }, text: string) => {
    world.clipboard = asSpreadsheetWrites([[text]]);
  })
  .when('she copies what she has selected', async ({ page, world }) => {
    world.clipboard = await take(page, 'copy');
  })
  .when('she cuts what she has selected', async ({ page, world }) => {
    world.clipboard = await take(page, 'cut');
  })
  .given('she has pasted', async ({ page, world }) => {
    await paste(page, clipboardOf(world));
  })
  .when('she pastes', async ({ page, world }) => {
    await paste(page, clipboardOf(world));
  })
  .then('a spreadsheet receives the cells\n$Cells', async ({ world }, cells: Cells) => {
    expect(cellsIn(clipboardOf(world)), 'The cells she copied, as a spreadsheet reads them').toEqual(cells);
  })
  .then('a spreadsheet receives nothing', async ({ world }) => {
    expect(clipboardOf(world), 'What she cut, as a spreadsheet reads it').toBe('');
  })
  .then('a spreadsheet receives one cell with the lines\n$Lines', async ({ world }, lines: string[]) => {
    expect(clipboardOf(world), 'The cell she copied, as a spreadsheet reads it').toBe(`"${lines.join('\n')}"`);
  })
  .then(['the sheet reports $Count of $Count cells pasted', 'the sheet reports $Count of $Count cell pasted'], async ({ page }, pasted: number, copied: number) => {
    await expect(page.getByRole('status', { name: 'Pasted', exact: true }), 'How many of the copied cells were pasted').toHaveText(`${pasted} of ${copied} ${copied === 1 ? 'cell' : 'cells'} pasted`);
  })
  .then('$SheetCell is marked as failing', async ({ page }, cell: SheetCell) => {
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).toHaveAttribute('aria-invalid', 'true');
  })
  .then(['she is warned of $UnwantedClass in $Count cell, and of nothing else', 'she is warned of $UnwantedClass in $Count cells, and of nothing else'], async ({ page }, unwanted: string, count: number) => {
    await expect(found(page), 'The classes of unwanted character she is warned of').toHaveCount(1);
    await expect(found(page).filter({ has: page.getByRole('checkbox', { name: `Fix ${unwanted}`, exact: true }) }).locator('td').last(), `The number of cells with ${unwanted}`).toHaveText(String(count));
  })
  .when('she chooses not to fix $UnwantedClass', async ({ page }, unwanted: string) => {
    await fix(page, unwanted).uncheck();
  })
  .when('she goes ahead with the paste', async ({ page }) => {
    await warning(page).getByRole('button', { name: 'Paste', exact: true }).click();
  })
  .when('she cancels the paste', async ({ page }) => {
    await warning(page).getByRole('button', { name: 'Cancel', exact: true }).click();
  });

function warning(page: Page) {
  return page.getByRole('dialog', { name: 'Unwanted characters' });
}

function found(page: Page) {
  return warning(page).locator('tbody tr');
}

function fix(page: Page, unwanted: string) {
  return warning(page).getByRole('checkbox', { name: `Fix ${unwanted}`, exact: true });
}
