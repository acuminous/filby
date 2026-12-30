import { type Page, expect } from '@playwright/test';

import { numberOf } from '../support/cells.js';
import { library } from '../support/library.js';

export default library()
  .given('$RowKey is the last row in view', async ({ page }, key: string) => {
    const row = await numberOf(page, key);
    const beneath = () =>
      row.evaluate((element) => {
        const scroller = element.closest('.sheet-scroller') as HTMLElement;
        return Math.round(element.getBoundingClientRect().bottom - scroller.getBoundingClientRect().top - scroller.clientHeight);
      });
    await row.evaluate((element, by) => element.closest('.sheet-scroller')?.scrollBy({ top: by }), await beneath());
    await expect.poll(beneath, { message: `How far the foot of the row of ${key} is beneath the foot of the sheet's window` }).toBe(0);
  })
  .when('she presses the down arrow', async ({ page }) => {
    await page.keyboard.press('ArrowDown');
  })
  .when('she presses the up arrow', async ({ page }) => {
    await page.keyboard.press('ArrowUp');
  })
  .when('she picks $Suggestion from the list', async ({ page }, value: string) => {
    await list(page).getByRole('option', { name: value, exact: true }).click();
  })
  .then('the cell suggests\n$Suggestions', async ({ page }, values: string[]) => {
    await expect(list(page).getByRole('option'), 'The values the cell suggests').toHaveText(values);
  })
  .then('the cell suggests nothing', async ({ page }) => {
    await expect(editor(page), 'The text being edited').toBeFocused();
    await expect(editor(page), 'The text being edited').not.toHaveValue('');
    await expect(list(page), 'The list of values the cell suggests').toHaveCount(0);
  })
  .then('the list ends with $LeftOver', async ({ page }, leftOver: string) => {
    await expect(list(page).locator(':scope > :last-child'), 'The last line of the list').toHaveText(leftOver);
    await expect(list(page).getByRole('option', { name: leftOver, exact: true }), `A value called ${leftOver}`).toHaveCount(0);
  })
  .then('the whole list is in view', async ({ page }) => {
    await expect(list(page), 'The list of values the cell suggests').toBeInViewport({ ratio: 1 });
  })
  .then('the list is on $Suggestion', async ({ page }, value: string) => {
    await expect(list(page).getByRole('option', { selected: true }), 'The value the list is on').toHaveText([value]);
  })
  .then('the list is on none of its values', async ({ page }) => {
    await expect(list(page).getByRole('option').first(), 'The first value the cell suggests').toBeVisible();
    await expect(list(page).getByRole('option', { selected: true }), 'The value the list is on').toHaveCount(0);
  });

function editor(page: Page) {
  return page.getByRole('tabpanel').getByRole('textbox', { name: /^Edit / });
}

function list(page: Page) {
  return page.getByRole('tabpanel').getByRole('listbox');
}
