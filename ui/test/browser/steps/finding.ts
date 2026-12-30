import { type Page, expect } from '@playwright/test';

import { cellAt, sheet } from '../support/cells.js';
import type { SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const LIT = /(^| )found( |$)/;

export default library()
  .given('she has looked for $Sought', lookFor)
  .when('she looks for $Sought', lookFor)
  .when('she looks in the column she is on', async ({ page }) => {
    await bar(page).getByRole('combobox', { name: 'Look in', exact: true }).selectOption('column');
  })
  .when('she enters $Replacement as the replacement', async ({ page }, replacement: string) => {
    await replacementBox(page).fill(replacement);
  })
  .when('she leaves the replacement blank', async ({ page }) => {
    await expect(replacementBox(page), 'The replacement').toHaveValue('');
  })
  .when('she replaces the match she is on', async ({ page }) => {
    await bar(page).getByRole('button', { name: 'Replace', exact: true }).click();
  })
  .when('she replaces every match', async ({ page }) => {
    await bar(page).getByRole('button', { name: 'Replace all', exact: true }).click();
  })
  .then('the find bar reads $MatchCount', async ({ page }, count: string) => {
    await expect(bar(page).getByRole('status', { name: 'Matches', exact: true }), 'The match she is on and the number of matches').toHaveText(count);
  })
  .then('$SheetCell is lit as a match', async ({ page }, cell: SheetCell) => {
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).toHaveClass(LIT);
  })
  .then('$SheetCell is not lit', async ({ page }, cell: SheetCell) => {
    await expect(await cellAt(page, cell), `The ${cell.field} of ${cell.key}`).not.toHaveClass(LIT);
  })
  .then('no cell is lit', async ({ page }) => {
    await expect(sheet(page).locator('tbody th[data-r]').first(), 'The first row of the sheet').toBeVisible();
    await expect(sheet(page).locator('td.found'), 'The cells lit as matches').toHaveCount(0);
  })
  .then(['the sheet reports $Count of $Count cells replaced', 'the sheet reports $Count of $Count cell replaced'], async ({ page }, replaced: number, matched: number) => {
    await expect(page.getByRole('status', { name: 'Replaced', exact: true }), 'How many of the matches were replaced').toHaveText(`${replaced} of ${matched} ${matched === 1 ? 'cell' : 'cells'} replaced`);
  })
  .then('find has closed', async ({ page }) => {
    await expect(sheet(page), 'The sheet').toBeFocused();
    await expect(bar(page), 'The find bar').toHaveCount(0);
  });

async function lookFor({ page }: Context, sought: string) {
  if ((await bar(page).count()) === 0) await sheet(page).focus();
  await page.keyboard.press('ControlOrMeta+F');
  await expect(findBox(page), 'The box for what she is looking for').toBeFocused();
  await findBox(page).fill(sought);
}

function bar(page: Page) {
  return page.getByRole('search', { name: 'Find and replace' });
}

function findBox(page: Page) {
  return bar(page).getByRole('textbox', { name: 'Find', exact: true });
}

function replacementBox(page: Page) {
  return bar(page).getByRole('textbox', { name: 'Replace with', exact: true });
}
