import { expect } from '@playwright/test';

import type { Environment, Person } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { addresses } from '../support/navigation.js';
import { type Context, personOf } from '../support/world.js';

export default library()
  .given('$Person is using the $Environment', async ({ page, world }, person: Person, environment: Environment) => {
    Object.assign(world, { person, environment });
    await page.goto(addresses.projections(environment));
  })
  .given('she has not signed in', async ({ page }) => {
    await expect(page.getByRole('button', { name: /^Sign in to / }), 'She is offered the chance to sign in').toBeVisible();
  })
  .given('she has signed in', signIn)
  .when('she signs in', signIn)
  .then('she is signed in as $Person', async ({ page }, person: Person) => {
    await expect(page.getByRole('group', { name: 'Signed in' }), 'The name she is signed in under').toContainText(person.name);
  });

async function signIn({ page, world }: Context) {
  const { userName, password } = personOf(world);
  await page.getByRole('button', { name: /^Sign in to / }).click();
  await page.getByRole('textbox', { name: 'User name' }).fill(userName);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Signed in' }), 'She is signed in').toBeVisible();
}
