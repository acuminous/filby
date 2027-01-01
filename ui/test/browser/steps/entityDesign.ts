import { type Locator, type Page, expect } from '@playwright/test';

import type { Row, Versioned } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { cellOf, expectRows, rowsIn } from '../support/listings.js';
import { addresses } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';

const named = ({ name, version }: Versioned) => `${name} v${version}`;

export default library()
  .given('she is looking at the design of the $Entity entity', look)
  .when('she looks at the design of the $Entity entity', look)
  .then('she sees that it refers to\n$References', async ({ page }, references: Row[]) => {
    await expectRows(listOf(page, 'References'), references, 'The entities it refers to');
  })
  .then('she sees that it is referred to by\n$References', async ({ page }, references: Row[]) => {
    await expectRows(listOf(page, 'Referenced by'), references, 'The entities that refer to it');
  })
  .then('she sees that it refers to no entity$', async ({ page }) => {
    await expectNone(page, 'References', 'The entities it refers to');
  })
  .then('she sees that no entity refers to it$', async ({ page }) => {
    await expectNone(page, 'Referenced by', 'The entities that refer to it');
  })
  .then('its $Field field is a $FieldType that refers to $Entity', async ({ page }, field: string, type: string, entity: Versioned) => {
    await expect(await typeOf(page, field), `The type of ${field}, and the entity it refers to`).toHaveText(`${type} → ${named(entity)}`);
  })
  .then('its $Field field is a $FieldType that refers to no entity$', async ({ page }, field: string, type: string) => {
    await expect(await typeOf(page, field), `The type of ${field}, which refers to no entity`).toHaveText(type);
  })
  .when('she picks $Entity from the entities it refers to', async ({ page }, entity: Versioned) => {
    await pick(listOf(page, 'References'), entity);
  })
  .when('she picks $Entity from the entities that refer to it', async ({ page }, entity: Versioned) => {
    await pick(listOf(page, 'Referenced by'), entity);
  })
  .when('she picks $Entity from beside the type of its $Field field', async ({ page }, entity: Versioned, field: string) => {
    await pick(await typeOf(page, field), entity);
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

function listOf(page: Page, name: string) {
  return design(page).getByRole('region', { name, exact: true }).locator('table.index');
}

async function typeOf(page: Page, field: string) {
  const fields = design(page).getByRole('region', { name: 'Fields', exact: true }).locator('table.index');
  return cellOf(fields, rowsIn(fields).filter({ has: page.locator('td:first-child').getByText(field, { exact: true }) }), 'Type');
}

async function pick(within: Locator, entity: Versioned) {
  await within.getByRole('link', { name: named(entity), exact: true }).click();
}

async function expectNone(page: Page, name: string, message: string) {
  await expect(design(page).getByRole('region', { name: 'Fields', exact: true }), 'The design of the entity').toBeVisible();
  await expect(design(page).getByRole('heading', { name, exact: true }), message).toHaveCount(0);
}
