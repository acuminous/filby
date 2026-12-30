import { type Page, type Route, expect } from '@playwright/test';

import type { Environment, Person } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { addresses, chooseFromMenu } from '../support/navigation.js';
import { signIn } from '../support/signingIn.js';
import { type Context, environmentOf } from '../support/world.js';

const LATER = 1000;

export default library()
  .given('it is $Moment', async ({ page }, moment: Date) => {
    await page.clock.setFixedTime(moment);
  })
  .given('she has opened the Workbook at $Moment', openAt)
  .when('she opens the Workbook at $Moment', openAt)
  .given('$Person has signed in and opened the Workbook', signInAndOpen)
  .when('$Person signs in and opens the Workbook', signInAndOpen)
  .given('a change set has since given $EntityName other rows', async ({ page, world }, name: string) => {
    await page.route(changeSetsOf(environmentOf(world), name), async (route: Route) => {
      const response = await route.fetch();
      const changeSets: { id: number; effective: string }[] = await response.json();
      const [latest, ...earlier] = changeSets.toSorted((a, b) => Date.parse(b.effective) - Date.parse(a.effective) || b.id - a.id);
      if (!latest) throw new Error(`${name} has no change set to follow`);
      await route.fulfill({ response, json: [...earlier, latest, { ...latest, id: Math.max(...changeSets.map(({ id }) => id)) + LATER }] });
    });
  })
  .then('she is told that the workbook was not restored, because $EntityName has different rows in force', async ({ page }, name: string) => {
    await expect(page.getByRole('main').getByRole('alert'), 'Why the workbook is not as she left it').toHaveText(`The workbook was not restored. ${name} has different rows in force.`);
  })
  .given('she has dismissed what she is told', dismiss)
  .when('she dismisses what she is told', dismiss)
  .then('she has nothing to undo', async ({ page }) => {
    await expect(page.getByRole('tabpanel').getByRole('grid'), 'The sheet').toBeVisible();
    await expect(page.getByRole('toolbar', { name: 'Edit' }).getByRole('button', { name: 'Undo', exact: true }), 'The way to undo').toBeDisabled();
  });

async function openAt({ page, world }: Context, moment: Date) {
  await page.goto('about:blank');
  await page.clock.setFixedTime(moment);
  await page.goto(addresses.projections(environmentOf(world)));
  await openWorkbook(page, environmentOf(world));
}

async function signInAndOpen({ page, world }: Context, person: Person) {
  world.person = person;
  await signIn(page, person);
  await openWorkbook(page, environmentOf(world));
}

async function openWorkbook(page: Page, environment: Environment) {
  await chooseFromMenu(page, environment, 'Workbook');
  await expect(page.getByRole('heading', { name: 'Workbook', exact: true }), 'The Workbook').toBeVisible();
}

async function dismiss({ page }: Context) {
  await page.getByRole('main').getByRole('button', { name: 'Dismiss', exact: true }).click();
  await expect(page.getByRole('main').getByRole('alert'), 'What she was told').toHaveCount(0);
}

function changeSetsOf(environment: Environment, name: string) {
  return (url: URL) => url.pathname.endsWith(`/servers/${environment.id}/admin/entities/${encodeURIComponent(name)}/v1/change-sets`);
}
