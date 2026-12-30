import { expect } from '@playwright/test';

import type { FieldValue, Row, Versioned } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { cellOf, expectRows, rowsIn } from '../support/listings.js';
import { addresses } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';

const SET = { rows: 'tr:not(.old)' };
const REPLACED = { rows: 'tr.old' };

export default library()
  .then('she is shown the $Entity entity', async ({ page, world }, entity: Versioned) => {
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('[aria-current="page"]'), 'The entity she is shown').toHaveText(`${entity.name} v${entity.version}`);
    await expect(page.getByRole('navigation', { name: 'Entity' }), 'She is shown an entity').toBeVisible();
    await expect(page, `She is at the ${entity.name} v${entity.version} entity`).toHaveURL(addresses.entity(environmentOf(world), entity));
  })
  .when('she looks at the timeline of the $Entity record with $FieldValue', async ({ page, world }, entity: Versioned, key: FieldValue) => {
    await page.goto(addresses.timeline(environmentOf(world), entity, key));
  })
  .given('she is looking at the $Entity record with $FieldValue at change set $ChangeSet', aggregate)
  .when('she looks at the $Entity record with $FieldValue at change set $ChangeSet', aggregate)
  .when('she looks at what change set $ChangeSet wrote to the $Entity record with $FieldValue', async ({ page, world }, changeSet: number, entity: Versioned, key: FieldValue) => {
    await page.goto(addresses.delta(environmentOf(world), entity, changeSet, key));
  })
  .when('she asks for the delta', async ({ page }) => {
    await page.getByRole('navigation', { name: 'Data' }).getByRole('link', { name: 'Delta', exact: true }).click();
  })
  .then('she sees the record\n$Records', async ({ page }, records: Row[]) => {
    await expectRows(page.locator('main table.records'), records, 'The record she is shown', SET);
  })
  .then('she is still looking at the record with $FieldValue', async ({ page }, { field, value }: FieldValue) => {
    await expect(page.getByRole('group', { name: 'Filters' }).getByRole('button', { name: `${field} is ${value}`, exact: true }), `The records are still filtered to the ${field} ${value}`).toBeVisible();
    await expectRows(page.locator('main table.records'), [{ [field]: value }], 'The record she is shown', SET);
  })
  .then('she sees that the change set replaced $FieldValue', async ({ page }, { field, value }: FieldValue) => {
    const records = page.locator('main table.records');
    const replaced = await cellOf(records, rowsIn(records, REPLACED), field);
    await expect(replaced.locator('.before'), `The ${field} that the change set replaced`).toHaveText(value);
  })
  .then('she sees that the change set replaced nothing', async ({ page }) => {
    const records = page.locator('main table.records');
    await expect(rowsIn(records, SET), 'The records that the change set wrote').not.toHaveCount(0);
    await expect(rowsIn(records, REPLACED), 'The values that the change set replaced').toHaveCount(0);
  });

async function aggregate({ page, world }: Context, entity: Versioned, key: FieldValue, changeSet: number) {
  await page.goto(addresses.aggregate(environmentOf(world), entity, changeSet, key));
}
