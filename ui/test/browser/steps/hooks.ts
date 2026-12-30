import { expect } from '@playwright/test';

import type { Row, Versioned } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { expectRows, expectRowsAmong, rowNamed } from '../support/listings.js';
import { addresses, chooseFromMenu } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';

export default library()
  .given('she has listed the hooks', list)
  .when('she lists the hooks', list)
  .then('she sees the hooks\n$Hooks', async ({ page }, hooks: Row[]) => {
    await expectRows(page.locator('main table.index'), hooks, 'The hooks she is shown');
  })
  .when('she picks $Hook', async ({ page }, hook: string) => {
    const index = page.locator('main table.index');
    await rowNamed(index, hook).getByRole('link', { name: hook, exact: true }).click();
  })
  .then('she is shown the $Hook hook, fired by $Event', async ({ page, world }, hook: string, event: string) => {
    await expect(page.getByRole('heading', { level: 1 }), 'The hook she is shown').toHaveText(hook);
    await expect(page.locator('main dl.facts dd'), `The event that fires ${hook}`).toHaveText(event);
    await expect(page, `She is at the ${hook} hook`).toHaveURL(addresses.hook(environmentOf(world), hook));
  })
  .when('she looks at the $Hook hook', async ({ page, world }, hook: string) => {
    await page.goto(addresses.hook(environmentOf(world), hook));
  })
  .then('she sees that it notifies of $Projection alone', async ({ page }, { name, version }: Versioned) => {
    await expectRows(notifications(page), [{ Projection: `${name} v${version}` }], 'The projections the hook notifies of');
  })
  .then('she sees that it notifies of $Count projections, including\n$ProjectionNames', async ({ page }, count: number, names: string[]) => {
    await expectRowsAmong(
      notifications(page),
      count,
      names.map((Projection) => ({ Projection })),
      'The projections the hook notifies of',
    );
  });

async function list({ page, world }: Context) {
  await chooseFromMenu(page, environmentOf(world), 'Hooks');
}

function notifications(page: Context['page']) {
  return page.getByRole('region', { name: 'Notifications' }).locator('table');
}
