import { type Locator, type Page, expect } from '@playwright/test';

import type { Row, Versioned } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { cellOf, expectRows, rowsIn } from '../support/listings.js';
import { addresses } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';

const NAME = 'td:first-child > span:first-child';
const KEY_MARK = 'td:first-child > .key';

const named = ({ name, version }: Versioned) => `${name} v${version}`;

export default library()
  .given('she is looking at the design of the $Entity entity', look)
  .when('she looks at the design of the $Entity entity', look)
  .then('she sees that its fields refer to\n$References', async ({ page }, references: Row[]) => {
    await expect.poll(() => referringFields(page), { message: 'The fields that refer to an entity' }).toEqual(references);
  })
  .then('she sees that none of its fields refers to an entity$', async ({ page }) => {
    await expect(rowsIn(fieldsOf(page)).first(), 'The fields of the entity').toBeVisible();
    await expect(fieldsOf(page).getByRole('columnheader', { name: 'References', exact: true }), 'The column of the entities its fields refer to').toHaveCount(0);
  })
  .then('she sees that it is referred to by\n$References', async ({ page }, references: Row[]) => {
    await expectRows(referrersOf(page), references, 'The entities that refer to it');
  })
  .then('she sees that no entity refers to it$', async ({ page }) => {
    await expect(rowsIn(fieldsOf(page)).first(), 'The fields of the entity').toBeVisible();
    await expect(design(page).getByRole('heading', { name: 'Referenced by', exact: true }), 'The entities that refer to it').toHaveCount(0);
  })
  .then('she sees that its key is the fields $Fields', async ({ page }, fields: string[]) => {
    await expect.poll(() => rowsIn(fieldsOf(page)).filter({ has: page.locator(KEY_MARK) }).locator(NAME).allTextContents(), { message: 'The fields marked as part of the key' }).toEqual(fields);
  })
  .then('its $Field field has been there since change set $ChangeSet', async ({ page }, field: string, changeSet: number) => {
    await expect(await sinceOf(page, field), `The change set that added ${field}`).toHaveText(`Change set #${changeSet}`);
  })
  .then('its $Field field has been there from the start$', async ({ page }, field: string) => {
    await expect(await sinceOf(page, field), `The change set that added ${field}`).toHaveText('');
  })
  .when('she picks $Entity from what its $Field field refers to', async ({ page }, entity: Versioned, field: string) => {
    await pick(await cellOf(fieldsOf(page), fieldNamed(page, field), 'References'), entity);
  })
  .when('she picks $Entity from the entities that refer to it', async ({ page }, entity: Versioned) => {
    await pick(referrersOf(page), entity);
  })
  .then('she is shown the design of the $Entity entity', async ({ page, world }, entity: Versioned) => {
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('[aria-current="page"]'), 'The entity she is shown').toHaveText(named(entity));
    await expect(page.getByRole('navigation', { name: 'Entity' }).locator('[aria-current="page"]'), 'The tab she is shown').toHaveText('Design');
    await expect(page, `She is at the design of the ${named(entity)} entity`).toHaveURL(addresses.entityDesign(environmentOf(world), entity));
  });

async function look({ page, world }: Context, entity: Versioned) {
  await page.goto(addresses.entityDesign(environmentOf(world), entity));
}

function design(page: Page) {
  return page.locator('main .entity-design');
}

function fieldsOf(page: Page) {
  return design(page).getByRole('region', { name: 'Fields', exact: true }).locator('table.index');
}

function referrersOf(page: Page) {
  return design(page).getByRole('region', { name: 'Referenced by', exact: true }).locator('table.index');
}

function fieldNamed(page: Page, field: string) {
  return rowsIn(fieldsOf(page)).filter({ has: page.locator(NAME).getByText(field, { exact: true }) });
}

async function sinceOf(page: Page, field: string) {
  return cellOf(fieldsOf(page), fieldNamed(page, field), 'Since');
}

async function referringFields(page: Page): Promise<Row[]> {
  const fields = fieldsOf(page);
  const column = await fields.locator(':scope > thead th').allTextContents();
  const found = await rowsIn(fields).evaluateAll(
    (rows, { name, references }) =>
      rows.map((row) => ({
        Field: row.querySelector(name)?.textContent ?? '',
        References: references < 0 ? '' : ((row.children[references] as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim(),
      })),
    { name: NAME, references: column.indexOf('References') },
  );
  return found.filter(({ References }) => References !== '');
}

async function pick(within: Locator, entity: Versioned) {
  await within.getByRole('link', { name: named(entity), exact: true }).click();
}
