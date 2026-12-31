import { expect } from '@playwright/test';

import type { Row, Versioned } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { expectRows } from '../support/listings.js';
import { addresses } from '../support/navigation.js';
import { environmentOf } from '../support/world.js';

export default library()
  .when('she looks at the design of the $Projection projection', async ({ page, world }, projection: Versioned) => {
    await page.goto(addresses.design(environmentOf(world), projection));
  })
  .then('she sees its columns\n$Columns', async ({ page }, columns: Row[]) => {
    await expectRows(page.locator('main .projection-design table.index'), columns, 'The columns of the query');
  })
  .then('she sees its query\n$Query', async ({ page }, query: string) => {
    const shown = () => page.getByRole('region', { name: 'Query' }).locator('pre').textContent();
    await expect.poll(shown, { message: 'The query she is shown' }).toBe(query);
  })
  .then('she sees that it is built from $Entity', async ({ page }, { name, version }: Versioned) => {
    await expect(page.locator('main .projection-design article.root').getByRole('link', { name: `${name} v${version}`, exact: true }), `The projection is built from ${name} v${version}`).toBeVisible();
  })
  .then('she sees neither columns nor a query', async ({ page }) => {
    const design = page.locator('main .projection-design');
    await expect(design.getByRole('heading', { name: 'Columns', exact: true }), 'The columns of a query').toHaveCount(0);
    await expect(design.getByRole('heading', { name: 'Query', exact: true }), 'A query').toHaveCount(0);
  });
