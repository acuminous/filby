import { type Page, expect } from '@playwright/test';

import { sheet } from '../support/cells.js';
import type { Computer, Row } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

export default library()
  .given('her computer is $Computer', async ({ page }, { platform }: Computer) => {
    const become = (platform: string) => Object.defineProperty(Navigator.prototype, 'platform', { get: () => platform, configurable: true });
    await page.addInitScript(become, platform);
    await page.evaluate(become, platform);
  })
  .given('she has asked for the keyboard shortcuts', ask)
  .when('she asks for the keyboard shortcuts', ask)
  .when('she closes the keyboard shortcuts', async ({ page }) => {
    await list(page).getByRole('button', { name: 'Close', exact: true }).click();
  })
  .then('she is shown the keyboard shortcuts', async ({ page }) => {
    await expect(list(page), 'The keyboard shortcuts').toBeVisible();
  })
  .then('the keyboard shortcuts have closed', async ({ page }) => {
    await expect(list(page), 'The keyboard shortcuts').toHaveCount(0);
    await expect(sheet(page), 'The sheet').toBeFocused();
  })
  .then('they include\n$Shortcuts', async ({ page }, shortcuts: Row[]) => {
    for (const { Shortcut: name, Keys: keys } of shortcuts) {
      const row = list(page).getByRole('row').filter({ has: page.getByRole('rowheader', { name, exact: true }) });
      await expect.poll(async () => (await row.getByRole('cell').innerText()).replace(/\s+/g, ' ').trim(), { message: `The keys for ${name}` }).toBe(keys);
    }
  })
  .then('she can reach the last of them, and the way to close them', async ({ page }) => {
    await list(page).getByRole('row').last().scrollIntoViewIfNeeded();
    await expect(list(page).getByRole('row').last(), 'The last of the keyboard shortcuts').toBeInViewport({ ratio: 1 });
    await expect(list(page).getByRole('button', { name: 'Close', exact: true }), 'The way to close the keyboard shortcuts').toBeInViewport({ ratio: 1 });
  });

async function ask({ page }: Context) {
  await page.getByRole('tabpanel').getByRole('button', { name: 'Keyboard shortcuts', exact: true }).click();
  await expect(list(page), 'The keyboard shortcuts').toBeVisible();
}

function list(page: Page) {
  return page.getByRole('dialog', { name: 'Keyboard shortcuts' });
}
