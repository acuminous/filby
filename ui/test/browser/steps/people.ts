import { expect } from '@playwright/test';

import type { Environment, Person } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { addresses } from '../support/navigation.js';
import { lapse, signIn } from '../support/signingIn.js';
import { type Context, personOf } from '../support/world.js';

export default library()
  .given('$Person is using the $Environment', async ({ page, world }, person: Person, environment: Environment) => {
    Object.assign(world, { person, environment });
    await page.goto(addresses.projections(environment));
  })
  .given('she has not signed in', async ({ page }) => {
    await expect(page.getByRole('button', { name: /^Sign in to / }), 'She is offered the chance to sign in').toBeVisible();
  })
  .given('she has signed in', signInAsHerself)
  .when('she signs in', signInAsHerself)
  .when('she signs out', async ({ page }) => {
    await page.getByRole('group', { name: 'Signed in' }).getByRole('button', { name: 'Sign out', exact: true }).click();
  })
  .given('her session has lapsed', async ({ page }) => {
    await lapse(page);
  })
  .then('she is signed in as $Person', async ({ page }, person: Person) => {
    await expect(page.getByRole('group', { name: 'Signed in' }), 'The name she is signed in under').toContainText(person.name);
  });

async function signInAsHerself({ page, world }: Context) {
  await signIn(page, personOf(world));
}
