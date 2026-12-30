import { type Page, expect } from '@playwright/test';

import { cellAt, sheet } from '../support/cells.js';
import type { SheetCell } from '../support/dictionary.js';
import { library } from '../support/library.js';

export default library()
  .when('she fills down', async ({ page }) => {
    await fillDown(page).click();
  })
  .then('she cannot fill down', async ({ page }) => {
    await expect(fillDown(page), 'The way to fill down').toBeDisabled();
  })
  .when('she drags the fill handle to $SheetCell', async ({ page }, cell: SheetCell) => {
    const from = await centreOf(sheet(page).getByRole('button', { name: 'Fill', exact: true }));
    const to = await centreOf(await cellAt(page, cell));
    await page.mouse.move(from.x, from.y);
    await page.mouse.down();
    await page.mouse.move(to.x, to.y, { steps: 5 });
    await page.mouse.up();
  });

function fillDown(page: Page) {
  return page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Fill down', exact: true });
}

async function centreOf(found: ReturnType<Page['locator']>) {
  const box = await found.boundingBox();
  if (!box) throw new Error('What she drags from or to is not on screen');
  return { x: box.x + box.width / 2, y: box.y + box.height / 2 };
}
