import { type Page, expect } from '@playwright/test';

import type { FieldValue, Request, Row, Versioned } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { cellOf, expectRows, expectRowsAmong, rowNamed } from '../support/listings.js';
import { addresses, chooseFromMenu } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';

const named = ({ name, version }: Versioned) => `${name} v${version}`;

export default library()
  .given('she has listed the projections', list)
  .when('she lists the projections', list)
  .then('she sees $Count projections, including\n$Projections', async ({ page }, count: number, projections: Row[]) => {
    await expectRowsAmong(page.locator('main table.index'), count, projections, 'The projections she is shown');
  })
  .when('she picks $Projection by its $ProjectionPart', async ({ page }, projection: Versioned, column: string) => {
    const index = page.locator('main table.index');
    const cell = await cellOf(index, rowNamed(index, named(projection)), column);
    await (column === 'Projection' ? cell.getByRole('link') : cell).click();
  })
  .when('she picks $Entity, the root entity of $Projection', async ({ page }, entity: Versioned, projection: Versioned) => {
    const index = page.locator('main table.index');
    const root = await cellOf(index, rowNamed(index, named(projection)), 'Root');
    await root.getByRole('link', { name: named(entity), exact: true }).click();
  })
  .then('she is shown the $Projection projection', async ({ page, world }, projection: Versioned) => {
    await expect(page.getByRole('navigation', { name: 'Breadcrumb' }).locator('[aria-current="page"]'), 'The projection she is shown').toHaveText(named(projection));
    await expect(page.getByRole('navigation', { name: 'Projection' }), 'She is shown a projection').toBeVisible();
    await expect(page, `She is at the ${named(projection)} projection`).toHaveURL(addresses.projection(environmentOf(world), projection));
  })
  .when('she looks at the $Projection projection', async ({ page, world }, projection: Versioned) => {
    await page.goto(addresses.projection(environmentOf(world), projection));
  })
  .given('she is looking at the $Projection projection at change set $ChangeSet, for $FieldValue', read)
  .when('she looks at the $Projection projection at change set $ChangeSet, for $FieldValue', read)
  .then(['she sees the document\n$Documents', 'she sees the documents\n$Documents'], async ({ page }, documents: Row[]) => {
    await expectRows(page.locator('main table.documents'), documents, 'The documents she is shown', { rows: 'tr.opens' });
  })
  .given('she has left out the $Property', leaveOut)
  .when('she leaves out the $Property', leaveOut)
  .when('she puts back what she left out', async ({ page }) => {
    await properties(page).getByRole('button', { name: 'Remove exclude', exact: true }).click();
  })
  .when('she asks for the $Property alone', async ({ page }, property: string) => {
    await choose(page, 'Include', property);
  })
  .then('each document in the response holds its $Properties alone', async ({ page }, properties: string[]) => {
    await page.getByRole('navigation', { name: 'View' }).getByRole('link', { name: 'JSON', exact: true }).click();
    const held = async () => (JSON.parse((await page.getByRole('region', { name: 'Response body' }).locator('pre').textContent()) ?? '[]') as Row[]).map((document) => Object.keys(document));
    await expect.poll(held, { message: 'What each document in the response holds' }).toEqual([properties]);
  })
  .when('she asks for the JSON view', async ({ page }) => {
    await page.getByRole('navigation', { name: 'View' }).getByRole('link', { name: 'JSON', exact: true }).click();
  })
  .then('she is shown the request $Request', async ({ page }, request: Request) => {
    const shown = async () => {
      const url = new URL((await page.locator('main .request .url').textContent()) ?? '');
      return { verb: await page.locator('main .request .verb').textContent(), path: url.pathname, query: url.search.slice(1) };
    };
    await expect.poll(shown, { message: 'The request an application would make' }).toEqual(request);
  })
  .then(['the response beneath it holds $Count document, with $FieldValue', 'the response beneath it holds $Count documents, each with $FieldValue'], async ({ page }, count: number, { field, value }: FieldValue) => {
    const held = async () => (JSON.parse((await page.getByRole('region', { name: 'Response body' }).locator('pre').textContent()) ?? '[]') as Row[]).map((document) => document[field]);
    await expect.poll(held, { message: `The ${field} of each document in the response` }).toEqual(Array(count).fill(value));
  });

async function list({ page, world }: Context) {
  await chooseFromMenu(page, environmentOf(world), 'Projections');
}

async function leaveOut({ page }: Context, property: string) {
  await choose(page, 'Exclude', property);
  await expect(properties(page).getByRole('button', { name: 'Remove exclude', exact: true }), `She has left out the ${property}`).toBeVisible();
}

async function choose(page: Page, kind: 'Include' | 'Exclude', property: string) {
  await properties(page).getByRole('button', { name: kind, exact: true }).click();
  await properties(page).getByRole('checkbox', { name: property, exact: true }).check();
  await properties(page).getByRole('button', { name: 'Apply', exact: true }).click();
}

function properties(page: Page) {
  return page.getByRole('group', { name: 'Properties' });
}

async function read({ page, world }: Context, projection: Versioned, changeSet: number, filter: FieldValue) {
  await page.goto(addresses.documents(environmentOf(world), projection, changeSet, filter));
}
