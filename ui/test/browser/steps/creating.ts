import { type Page, expect } from '@playwright/test';

import type { Row } from '../support/dictionary.js';
import type { Environment } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { expectRows } from '../support/listings.js';
import { changeSetFor } from '../support/migrations.js';
import { addresses } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';

const REISSUED = ['Change set', 'Effective from'];
const CREATE = 'Create';
const CREATE_AND_PROPOSE = 'Create and propose';

export default library()
  .then('she cannot create a change set', async ({ page }) => {
    await expect(creator(page), 'The way to create a change set').toBeDisabled();
  })
  .then('she can create a change set', async ({ page }) => {
    await expect(creator(page), 'The way to create a change set').toBeEnabled();
    await expect(creator(page), 'The way to create a change set').toBeInViewport({ ratio: 1 });
  })
  .given('she has asked for a change set', async ({ page }) => {
    await creator(page).click();
    await expect(asked(page), 'What the change set will change').toBeVisible();
  })
  .when('she asks for a change set', async ({ page }) => {
    await creator(page).click();
  })
  .then('she is shown what it will change\n$RowCounts', async ({ page }, counts: Row[]) => {
    await expectRows(asked(page).locator('table.counts'), counts, 'The rows the change set adds, changes and deletes in each entity');
  })
  .then('the $Ordinal change set is $Description, from $Day at $TimeOfDay\n$RowCounts', async ({ page }, index: number, description: string, date: string, time: string, counts: Row[]) => {
    const changeSet = changeSets(page).nth(index);
    await expect(changeSet.locator('.name'), 'The description of the change set').toHaveText(description);
    await expect(changeSet.locator('.branches'), 'The moment from which the change set takes effect').toContainText(`${date} ${time} `);
    await expectRows(changeSet.locator('table.counts'), counts, `The rows that ${description} adds, changes and deletes in each entity`);
  })
  .then('it is the only change set', async ({ page }) => {
    await expect(changeSets(page), 'The change sets she is shown').toHaveCount(1);
    await expect(changeSets(page).locator('.position'), 'The number on the only change set').toHaveCount(0);
  })
  .then('they are numbered $Numbering and $Numbering', async ({ page }, first: string, second: string) => {
    await expect(changeSets(page).locator('.position'), 'The number on each change set').toHaveText([first, second]);
  })
  .then('she is told that the change does not end later than it takes effect', async ({ page }) => {
    await expect(refusal(page), 'Why no change set was offered').toHaveText('Effective until is not later than Effective from');
  })
  .then('she is not shown what it will change', async ({ page }) => {
    await expect(page.getByRole('main').getByRole('alert').or(page.getByRole('tabpanel').getByRole('group', { name: 'Failures', exact: true })), 'Why no change set was offered').toBeVisible();
    await expect(asked(page), 'What the change set will change').toHaveCount(0);
  })
  .then('she is told that $Count later change sets for the same entities will be re-issued\n$Reissued', async ({ page }, count: number, reissued: Row[]) => {
    const listed = () => changeSets(page).first().getByRole('table', { name: `${count} later change sets for the same entities will be re-issued`, exact: true }).locator('tbody tr').evaluateAll((rows, columns) => rows.map((row) => Object.fromEntries([...row.children].map((cell, index) => [columns[index], (cell.textContent ?? '').trim().replace(' at ', ', ')]))), REISSUED);
    await expect.poll(listed, { message: 'The later change sets that the change set re-issues, earliest first' }).toEqual(reissued);
  })
  .then('she is not told that any change set will be re-issued', async ({ page }) => {
    await expect(asked(page).locator('table.counts'), 'What the change set will change').toBeVisible();
    await expect(asked(page).locator('table.later'), 'The later change sets that the change set re-issues').toHaveCount(0);
  })
  .when('she creates it', async (context) => {
    await create(context, CREATE);
  })
  .when('she creates and proposes it', async (context) => {
    await create(context, CREATE_AND_PROPOSE);
  })
  .given('she has created a change set', async (context) => {
    await creator(context.page).click();
    await create(context, CREATE);
  })
  .given('she has created and proposed a change set', async (context) => {
    await creator(context.page).click();
    await create(context, CREATE_AND_PROPOSE);
  })
  .when('she tries to create it', async ({ page }) => {
    await confirm(page, CREATE);
  })
  .then('she is taken to the releases of the $Environment', async ({ page }, environment: Environment) => {
    await expect(page, 'The page she is taken to').toHaveURL(new RegExp(`${addresses.releases(environment)}$`));
  })
  .given('the $Environment takes no drafts at the moment', async ({ filbyUi }) => {
    filbyUi.refuseDrafts();
  })
  .then('she is told that it was not created', async ({ page }) => {
    await expect(asked(page).getByRole('alert'), 'Why the change set was not created').toHaveText(/\S/);
  })
  .when('she cancels the change set', async ({ page }) => {
    await asked(page).getByRole('button', { name: 'Cancel', exact: true }).click();
    await expect(asked(page), 'What the change set will change').toHaveCount(0);
  })
  .given('$Migration has been merged but not deployed, with a change set for $EntityName that takes effect on $Day', async ({ world, filbyUi }, name: string, entity: string, date: string) => {
    filbyUi.merge(environmentOf(world).id, { name, title: `${entity} changes`, content: changeSetFor(entity, date) });
  })
  .given('the SQL migration $Migration has been merged but not deployed', async ({ world, filbyUi }, name: string) => {
    filbyUi.merge(environmentOf(world).id, { name, title: 'Indexes', content: 'CREATE INDEX park_name ON park_v1 (name);\n' });
  })
  .then('she is told that $Migration is awaiting deployment and changes $EntityName', async ({ page }, migration: string, entity: string) => {
    await expect(refusal(page), 'Why no change set was offered').toHaveText(`${migration} is awaiting deployment and changes ${entity}.`);
  })
  .then('she is told that $Migration is awaiting deployment, and that Filby cannot tell what it changes', async ({ page }, migration: string) => {
    await expect(refusal(page), 'Why no change set was offered').toHaveText(`${migration} is awaiting deployment, and Filby cannot tell what it changes.`);
  })
  .then('she is told that $EntityName has different rows in force since the workbook loaded them', async ({ page }, name: string) => {
    await expect(refusal(page), 'Why no change set was offered').toHaveText(`${name} has different rows in force since the workbook loaded them`);
  });

async function create({ page, world }: Context, button: string) {
  await confirm(page, button);
  await expect(page, 'The page she is taken to').toHaveURL(new RegExp(`${addresses.releases(environmentOf(world))}$`));
  await expect(page.getByRole('heading', { name: 'Releases', exact: true }), 'The releases').toBeVisible();
}

async function confirm(page: Page, button: string) {
  await asked(page).getByRole('button', { name: button, exact: true }).click();
}

function creator(page: Page) {
  return page.getByRole('button', { name: 'Create', exact: true }).and(page.locator('.create')).last();
}

function asked(page: Page) {
  return page.getByRole('dialog', { name: 'Create change set', exact: true });
}

function changeSets(page: Page) {
  return asked(page).getByRole('region');
}

function refusal(page: Page) {
  return page.getByRole('main').getByRole('alert');
}
