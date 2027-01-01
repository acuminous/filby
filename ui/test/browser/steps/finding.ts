import { type Page, expect } from '@playwright/test';

import { cellAt, sheet } from '../support/cells.js';
import type { SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const LIT = /(^| )found( |$)/;

export default library()
  .given('she has looked for $Sought', lookFor)
  .when('she looks for $Sought', lookFor)
  .when('she looks for the regular expression $Sought', async (context, sought: string) => {
    await openFind(context);
    await bar(context.page).getByRole('combobox', { name: 'Find as', exact: true }).selectOption('Regular expression');
    await findBox(context.page).fill(sought);
  })
  .given('the page notes each pattern that it works out itself', async ({ page }) => {
    await page.evaluate(() => {
      const worked: string[] = [];
      const exec = RegExp.prototype.exec;
      RegExp.prototype.exec = function (text: string) {
        worked.push(this.source);
        return exec.call(this, text);
      };
      Object.assign(window, { worked });
    });
  })
  .then('the page has worked out $Sought itself', async ({ page }, sought: string) => {
    expect(await workedOut(page), 'The patterns the page has worked out itself').toContain(sought);
  })
  .then('the page has not worked out $Sought itself', async ({ page }, sought: string) => {
    expect(await workedOut(page), 'The patterns the page has worked out itself').not.toContain(sought);
  })
  .when('she stops matching case', async ({ page }) => {
    await bar(page).getByRole('checkbox', { name: 'Match case', exact: true }).uncheck();
  })
  .when('she looks only in the $Field column', async ({ page }, field: string) => {
    await lookOnlyIn(page, [field]);
  })
  .when('she looks only in the $Fields columns', async ({ page }, fields: string[]) => {
    await lookOnlyIn(page, fields);
  })
  .when('she looks in the $Field column as well', async ({ page }, field: string) => {
    await (await columns(page)).getByRole('checkbox', { name: field, exact: true }).check();
  })
  .then(['she is looking in $Count of $Count columns', 'she is looking in $Count of $Count column'], async ({ page }, looked: number, all: number) => {
    await expect(bar(page).getByRole('button', { name: /^Columns/ }), 'How many of the columns she is looking in').toHaveText(`Columns${looked} of ${all}`);
  })
  .then('the expression is marked as one that cannot be read', async ({ page }) => {
    await expect(findBox(page), 'The box for what she is looking for').toHaveAttribute('aria-invalid', 'true');
  })
  .then('the expression is not marked', async ({ page }) => {
    await expect(findBox(page), 'The box for what she is looking for').not.toHaveAttribute('aria-invalid');
  })
  .then('she cannot replace', async ({ page }) => {
    await expect(bar(page).getByRole('button', { name: 'Replace', exact: true }), 'The way to replace the match she is on').toBeDisabled();
    await expect(bar(page).getByRole('button', { name: 'Replace all', exact: true }), 'The way to replace every match').toBeDisabled();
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

async function lookFor(context: Context, sought: string) {
  await openFind(context);
  await findBox(context.page).fill(sought);
}

async function openFind({ page }: Context) {
  if ((await bar(page).count()) === 0) await sheet(page).focus();
  await page.keyboard.press('ControlOrMeta+F');
  await expect(findBox(page), 'The box for what she is looking for').toBeFocused();
}

function workedOut(page: Page) {
  return page.evaluate(() => [...new Set((window as unknown as { worked: string[] }).worked)]);
}

async function columns(page: Page) {
  const list = bar(page).getByRole('group', { name: 'Columns', exact: true });
  if ((await list.count()) === 0) await bar(page).getByRole('button', { name: /^Columns/ }).click();
  return list;
}

async function lookOnlyIn(page: Page, fields: string[]) {
  const list = await columns(page);
  await list.getByRole('checkbox', { name: 'All', exact: true }).check();
  await list.getByRole('checkbox', { name: 'All', exact: true }).uncheck();
  for (const field of fields) await list.getByRole('checkbox', { name: field, exact: true }).check();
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
