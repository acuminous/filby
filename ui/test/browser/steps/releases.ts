import { expect } from '@playwright/test';

import type { Environment, Person } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { rowsIn } from '../support/listings.js';
import { changeSetFor } from '../support/migrations.js';
import { addresses } from '../support/navigation.js';
import { signIn } from '../support/signingIn.js';
import { type Context, changeOf, environmentOf } from '../support/world.js';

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
  .then('it adds the migrations $Migration and $Migration, in that order', async ({ page, world }, first: string, second: string) => {
    const change = changeOf(world);
    await expect(rowFor(page, change).locator('.change .files li'), `The migrations that ${change} adds, in order`).toHaveText([first, second]);
  })
  .then('she sees that $Change is $Currency', async ({ page, world }, change: string, currency: string) => {
    world.change = change;
    await expect(rowFor(page, change).locator('.standing .currency'), `Whether ${change} is behind or overtaken`).toHaveText(currency);
  })
  .then('she sees that $Change is no longer $Currency', async ({ page, world }, change: string, currency: string) => {
    world.change = change;
    await expect(rowFor(page, change), `The draft ${change}`).toHaveCount(1);
    await expect(rowFor(page, change).locator('.standing .currency'), `${change} is ${currency}`).toHaveCount(0);
  })
  .given('$Migration has been merged first, with a change set for $EntityName that takes effect on $Day', mergeFirst)
  .when('$Migration is merged first, with a change set for $EntityName that takes effect on $Day', mergeFirst)
  .given('she has updated $Change', async (context, change: string) => {
    await act(context, 'Update', change);
    await expect(rowFor(context.page, change).locator('.standing .currency'), `${change} is behind`).toHaveCount(0);
  })
  .when('she updates $Change', (context, change: string) => act(context, 'Update', change))
  .when('she proposes $Change', (context, change: string) => act(context, 'Propose', change))
  .when('she approves $Change', (context, change: string) => act(context, 'Approve', change))
  .when('she merges $Change', (context, change: string) => act(context, 'Merge', change))
  .when('she withdraws $Change', (context, change: string) => act(context, 'Withdraw', change))
  .when('$Person takes over from her', async ({ page, world }, person: Person) => {
    await page.getByRole('group', { name: 'Signed in' }).getByRole('button', { name: 'Sign out', exact: true }).click();
    world.person = person;
    await signIn(page, person);
  })
  .when('$Change is deployed', async ({ world, filbyUi }, change: string) => {
    world.change = change;
    filbyUi.deploy(environmentOf(world).id);
  })
  .then('it offers her $Actions', async ({ page, world }, actions: string[]) => {
    const change = changeOf(world);
    const offered = () => rowFor(page, change).locator('.acts button').allInnerTexts();
    await expect.poll(offered, { message: `What she can do with ${change}` }).toEqual(actions);
  });

async function mergeFirst({ world, filbyUi }: Context, name: string, entity: string, date: string) {
  filbyUi.merge(environmentOf(world).id, { name, title: `${entity} changes`, content: changeSetFor(entity, date) });
}

async function act({ page, world }: Context, action: string, change: string) {
  world.change = change;
  await rowFor(page, change).locator('.acts').getByRole('button', { name: action, exact: true }).click();
  const asked = page.getByRole('dialog');
  await asked.getByRole('button', { name: action, exact: true }).click();
  await expect(asked, `The question asked before she can ${action.toLowerCase()} ${change}`).toHaveCount(0);
}

function releases(page: Context['page']) {
  return page.locator('main table.releases');
}

function rowFor(page: Context['page'], change: string) {
  return rowsIn(releases(page)).filter({ has: page.locator('.change .name').getByText(change, { exact: true }) });
}
