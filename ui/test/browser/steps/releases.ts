import { expect } from '@playwright/test';

import type { Environment, Person } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { rowsIn } from '../support/listings.js';
import { addresses } from '../support/navigation.js';
import { type Context, changeOf } from '../support/world.js';

export default library()
  .given('$Person is looking at the releases of the $Environment', async ({ page, world }, person: Person, environment: Environment) => {
    Object.assign(world, { person, environment });
    await page.goto(addresses.releases(environment));
  })
  .then(['she sees the change $Change, by $Person', 'she sees the draft $Change, by $Person'], async ({ page }, change: string, author: Person) => {
    await expect(rowFor(page, change).locator('.author .who'), `The author of ${change}`).toHaveText(author.name);
  })
  .then('she does not see the draft $Change', async ({ page }, change: string) => {
    await expect(rowsIn(releases(page)), 'The changes she is shown').not.toHaveCount(0);
    await expect(rowFor(page, change), `The draft ${change} is hidden from her`).toHaveCount(0);
  })
  .then('she sees that $Change has the status $Status', async ({ page, world }, change: string, status: string) => {
    world.change = change;
    await expect(rowFor(page, change).locator('.standing > div').first(), `The status of ${change}`).toHaveText(status);
  })
  .then('it adds the migration $Migration', async ({ page, world }, migration: string) => {
    const change = changeOf(world);
    await expect(rowFor(page, change).locator('.change').getByText(migration, { exact: true }), `The migration that ${change} adds`).toBeVisible();
  })
  .then('it offers her $Actions', async ({ page, world }, actions: string[]) => {
    const change = changeOf(world);
    const offered = () => rowFor(page, change).locator('.acts button').allInnerTexts();
    await expect.poll(offered, { message: `What she can do with ${change}` }).toEqual(actions);
  });

function releases(page: Context['page']) {
  return page.locator('main table.releases');
}

function rowFor(page: Context['page'], change: string) {
  return rowsIn(releases(page)).filter({ has: page.locator('.change .name').getByText(change, { exact: true }) });
}
