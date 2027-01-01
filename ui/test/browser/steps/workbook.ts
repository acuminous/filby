import { type Locator, type Page, type Route, expect } from '@playwright/test';

import type { SheetCell } from '../support/dictionary.js';
import type { Environment } from '../support/holidayPark.js';
import { library } from '../support/library.js';
import { chooseWorkbook, editOf, spaceOf } from '../support/navigation.js';
import { type Context, environmentOf } from '../support/world.js';
import type { Drafting } from '../ui.js';

const DESCRIPTION = 'Prices for the summer';
const STEPS_BACK = 30;
const TAB_STOPS = 60;

export default library()
  .then('$Space offers her the Workbook under Edit, above its environments', async ({ page }, space: string) => {
    await expect(workbookIn(editOf(page, space)), `The Workbook under Edit in ${space}`).toBeVisible();
    await expect(spaceOf(page, space).getByRole('button').first(), `The first group of ${space}`).toHaveAccessibleName('Edit');
  })
  .then('$Space does not offer her the Workbook', async ({ page }, space: string) => {
    await expect(spaceOf(page, space).getByRole('link', { name: /^Entities/ }), `The menu of ${space}`).toBeVisible();
    await expect(opener(page, space), `Edit in ${space}`).toHaveCount(0);
    await expect(workbookIn(spaceOf(page, space)), `The Workbook in ${space}`).toHaveCount(0);
  })
  .then('$Space keeps the Workbook out of sight', async ({ page }, space: string) => {
    await expect(opener(page, space), `Edit in ${space}`).toHaveAttribute('aria-expanded', 'false');
    await expect(workbookIn(spaceOf(page, space)), `The Workbook in ${space}`).toHaveCount(0);
  })
  .then('the $Environment does not list the Workbook', async ({ page }, environment: Environment) => {
    const menu = await menuOf(page, environment);
    await expect(menu.getByRole('link', { name: /^Entities/ }), `The menu of the ${environment.called}`).toBeVisible();
    await expect(workbookIn(menu), `The Workbook in the menu of the ${environment.called}`).toHaveCount(0);
  })
  .when('she closes Edit$', async ({ page, world }) => {
    await opener(page, environmentOf(world).space).click();
  })
  .when('she closes Edit with the keyboard', async ({ page, world }) => {
    const edit = opener(page, environmentOf(world).space);
    await tabTo(page, edit, 'Edit');
    await page.keyboard.press('Enter');
    await expect(edit, 'Edit').toHaveAttribute('aria-expanded', 'false');
  })
  .when('she opens Edit$', async ({ page, world }) => {
    await opener(page, environmentOf(world).space).click();
  })
  .when('she opens Edit with the keyboard', async ({ page, world }) => {
    const edit = opener(page, environmentOf(world).space);
    await expect(edit, 'Edit').toBeFocused();
    await page.keyboard.press('Enter');
    await expect(edit, 'Edit').toHaveAttribute('aria-expanded', 'true');
  })
  .when('she chooses the Workbook with the keyboard', async ({ page, world }) => {
    await page.keyboard.press(nextStop(page));
    await expect(workbookIn(editOf(page, environmentOf(world).space)), 'The Workbook under Edit').toBeFocused();
    await page.keyboard.press('Enter');
  })
  .then('she is in the Workbook', async ({ page, world }) => {
    await expect(page.getByRole('heading', { name: 'Workbook', exact: true }), 'The Workbook').toBeVisible();
    await expect(workbookIn(editOf(page, environmentOf(world).space)), 'The Workbook under Edit').toHaveAttribute('aria-current', 'page');
  })
  .given('her computer keeps time in $TimeZone', async ({ page }, zone: string) => {
    expect(await page.evaluate(() => Intl.DateTimeFormat().resolvedOptions().timeZone), 'The time zone of her computer').toBe(zone);
  })
  .given('the drafting time zone is $TimeZone', async (context, timezone: string) => {
    await draft(context, { timezone });
  })
  .given('nobody may choose the time zone of a workbook', async (context) => {
    await draft(context, { lockTimezone: true });
  })
  .given('she has opened the Workbook', openWorkbook)
  .when('she opens the Workbook', openWorkbook)
  .given('she has started a workbook that takes effect on $Day', start)
  .when('she starts a workbook that takes effect on $Day', start)
  .given('she has said that the workbook takes effect on $Day', takeEffect)
  .when('she says that the workbook takes effect on $Day', takeEffect)
  .given('she has described the workbook as $Description', describe)
  .when('she describes the workbook as $Description', describe)
  .given('she has said that the workbook is in $TimeZone', inZone)
  .when('she says that the workbook is in $TimeZone', inZone)
  .then('the workbook takes effect at $TimeOfDay in $TimeZone', async ({ page }, time: string, zone: string) => {
    await expect(page.getByLabel('Time', { exact: true }), 'The time at which the workbook takes effect').toHaveValue(time);
    await expect(page.getByLabel('Time zone'), 'The time zone of the workbook').toHaveValue(zone);
  })
  .then('she cannot change the time zone of the workbook', async ({ page }) => {
    await expect(page.getByLabel('Time zone'), 'The time zone of the workbook').toBeVisible();
    await expect(page.getByLabel('Time zone'), 'The time zone of the workbook').not.toBeEditable();
  })
  .then('the workbook takes effect on $Day', async ({ page }, date: string) => {
    await expect(page.getByLabel('Effective from'), 'The date on which the workbook takes effect').toBeEnabled();
    await expect(page.getByLabel('Effective from'), 'The date on which the workbook takes effect').toHaveValue(date);
  })
  .given('she has said that the change ends on $Day at $TimeOfDay', endAt)
  .given('she has said that the change ends on $Day', endOn)
  .when('she says that the change ends on $Day', endOn)
  .when('she says that the change does not end', async ({ page }) => {
    await endDate(page).fill('');
    await endDate(page).blur();
  })
  .then('the change ends on $Day at $TimeOfDay', async ({ page }, date: string, time: string) => {
    await expect(endDate(page), 'The date on which the change ends').toHaveValue(date);
    await expect(endTime(page), 'The time at which the change ends').toHaveValue(time);
  })
  .then('the change does not end', async ({ page }) => {
    await expect(endDate(page), 'The date on which the change ends').toBeVisible();
    await expect(endDate(page), 'The date on which the change ends').toHaveValue('');
  })
  .then('she is told that times are shown in $TimeZone', async ({ page }, zone: string) => {
    await expect(page.getByRole('contentinfo'), 'The time zone named at the foot of the page').toHaveText(`Times are shown in ${zone}`);
  })
  .then(['she cannot add an entity', 'she still cannot add an entity'], async ({ page }) => {
    await expect(adder(page), 'The way to add an entity').toBeDisabled();
  })
  .then('she can add an entity', async ({ page }) => {
    await expect(adder(page), 'The way to add an entity').toBeEnabled();
  })
  .when('she adds $EntityName', async ({ page }, name: string) => {
    await add(page, name);
  })
  .given('she has been told that $EntityName cannot be opened', async ({ page }, entity: string) => {
    await adder(page).selectOption({ label: entity });
    await expect(page.getByRole('main').getByRole('alert'), 'Why the entity was not opened').toContainText(`${entity} cannot be opened.`);
  })
  .when('she tries to add $EntityName', tryToAdd)
  .given(['she has added $EntityNames', 'she has added $EntityName'], async ({ page }, names: string | string[]) => {
    for (const name of [names].flat()) await add(page, name);
  })
  .given('the $Field of $EntityName is declared as $FieldType', async ({ page, world }, name: string, entity: string, type: string) => {
    await page.route(declarationOf(environmentOf(world), entity), async (route: Route) => {
      const response = await route.fetch();
      const declaration: { fields: { name: string; type: string }[] } = await response.json();
      if (!declaration.fields.some((field) => field.name === name)) throw new Error(`${entity} has no field named ${name}`);
      await route.fulfill({ response, json: { ...declaration, fields: declaration.fields.map((field) => (field.name === name ? { ...field, type } : field)) } });
    });
  })
  .given('$SheetCell in $EntityName is $NotFinite', async ({ page, world }, cell: SheetCell, entity: string, value: string) => {
    const route = new URL(`/servers/${environmentOf(world).id}/admin/entities/${encodeURIComponent(entity)}/v1`, page.url());
    const changeSets: { id: number }[] = await (await page.request.get(`${route}/change-sets`)).json();
    const records = await (await page.request.get(`${route}/aggregate?fby_change_set_id=${changeSets.at(-1)?.id}&fby_format=csv`)).text();
    const lines: string[][] = records.trim().split('\r\n').map((line: string) => line.split(','));
    const row = lines.find((values) => values.includes(cell.key));
    expect(row?.[lines[0]?.indexOf(cell.field) ?? -1], `The ${cell.field} of ${cell.key} that ${entity} holds`).toBe(value);
  })
  .then('she is told that $EntityName cannot be opened, because a $Field is $NotFinite', async ({ page }, entity: string, name: string, value: string) => {
    await expect(page.getByRole('main').getByRole('alert'), 'Why the entity was not opened').toHaveText(`${entity} cannot be opened. ${name} is ${value}.`);
  })
  .then('she is told that $EntityName cannot be opened, because $Field is $FieldType', async ({ page }, entity: string, name: string, type: string) => {
    await expect(page.getByRole('main').getByRole('alert'), 'Why the entity was not opened').toHaveText(`${entity} cannot be opened. ${name} is ${type}.`);
  })
  .then('she is offered $EntityName', async ({ page }, name: string) => {
    await expect.poll(() => offered(page), { message: 'The entities she can add' }).toContain(name);
  })
  .then('she is not offered $EntityName', async ({ page }, name: string) => {
    await expect.poll(() => offered(page), { message: 'The entities she can add' }).not.toContain(name);
    await expect.poll(() => offered(page), { message: 'The entities she can add' }).not.toEqual([]);
  })
  .then('the workbook has the tabs\n$Tabs', async ({ page }, names: string[]) => {
    await expect(tabs(page), 'The tabs of the workbook, in order').toHaveText(names);
  })
  .then('the workbook has no tabs', async ({ page }) => {
    await expect(adder(page), 'The way to add an entity').toBeVisible();
    await expect(tabs(page), 'The tabs of the workbook').toHaveCount(0);
  })
  .given('she has turned to $EntityName', turnTo)
  .when('she turns to $EntityName', turnTo)
  .then('$EntityName is the tab on show', async ({ page }, name: string) => {
    await expect(tab(page, name), `The tab ${name}`).toHaveAttribute('aria-selected', 'true');
    await expect(page.getByRole('tabpanel'), 'The entity on show').toHaveAccessibleName(name);
  })
  .when('she drags $EntityName past $EntityName', async ({ page }, moved: string, target: string) => {
    const [from, to] = [await boxOf(tab(page, moved)), await boxOf(tab(page, target))];
    const height = from.y + from.height / 2;
    await page.mouse.move(from.x + 4, height);
    await page.mouse.down();
    await page.mouse.move(from.x + 24, height, { steps: 4 });
    await page.mouse.move(to.x + to.width - 2, height, { steps: 12 });
    await page.mouse.up();
  })
  .when('she removes $EntityName', async ({ page }, name: string) => {
    await page.getByRole('button', { name: `Remove ${name}`, exact: true }).click();
  })
  .then('$EntityName is in view', async ({ page }, name: string) => {
    await expect(tab(page, name), `The tab ${name}`).toBeInViewport({ ratio: 1 });
    await expect.poll(() => clipped(tab(page, name)), { message: `How much of the tab ${name} the row of tabs cuts off` }).toBe(false);
  })
  .then('$EntityName is out of view', async ({ page }, name: string) => {
    await expect.poll(() => clipped(tab(page, name)), { message: `Whether the row of tabs cuts off the tab ${name}` }).toBe(true);
  })
  .when('she moves back through the tabs to $EntityName', async ({ page }, name: string) => {
    const earlier = page.getByRole('button', { name: 'Earlier tabs' });
    for (let step = 0; step < STEPS_BACK && (await clipped(tab(page, name))); step++) {
      const before = await positionOf(page);
      await earlier.click();
      await expect.poll(() => positionOf(page), { message: 'The tabs move when she asks for earlier ones' }).toBeLessThan(before);
    }
  })
  .then('$EntityName is marked as changed', async ({ page }, name: string) => {
    await expect(tab(page, name).getByRole('img', { name: 'Has changes' }), `The mark on the tab ${name}`).toBeVisible();
  })
  .then('$EntityName is not marked as changed', async ({ page }, name: string) => {
    await expect(tab(page, name), `The tab ${name}`).toBeVisible();
    await expect(tab(page, name).getByRole('img', { name: 'Has changes' }), `The mark on the tab ${name}`).toHaveCount(0);
  })
  .when('she discards the workbook', async ({ page }) => {
    await page.getByRole('button', { name: 'Discard', exact: true }).click();
  })
  .then('she is asked "$Question"', async ({ page }, question: string) => {
    await expect(page.getByRole('dialog').locator('.line'), 'What the dialogue asks').toHaveText(question);
  })
  .when('she answers $Answer', async ({ page }, answer: string) => {
    await page.getByRole('dialog').getByRole('button', { name: answer, exact: true }).click();
    await expect(page.getByRole('dialog'), 'The dialogue').toHaveCount(0);
  })
  .then('she is told that $EntityName has different rows in force on that date', async ({ page }, name: string) => {
    await expect(page.getByRole('main').getByRole('alert'), 'Why the date was refused').toHaveText(`${name} has different rows in force on that date`);
  })
  .given('she has maximised the workbook', maximise)
  .when('she maximises the workbook', maximise)
  .when('she presses Escape', async ({ page }) => {
    await page.keyboard.press('Escape');
  })
  .when('she restores the workbook', async ({ page }) => {
    await page.getByRole('button', { name: 'Restore', exact: true }).click();
  })
  .then('she sees nothing but the workbook', async ({ page }) => {
    await expect(page.getByRole('button', { name: 'Restore', exact: true }), 'The way out of the maximised workbook').toBeVisible();
    await expect.poll(() => covered(page), { message: 'What lies outside the workbook' }).toEqual([]);
  })
  .then('she sees the menu beside the workbook', async ({ page, world }) => {
    await expect(workbookIn(editOf(page, environmentOf(world).space)), 'The Workbook in the menu').toBeInViewport();
    await expect(tabs(page).first(), 'The first tab of the workbook').toBeInViewport();
  })
  .when('she collapses the menu', async ({ page }) => {
    await page.getByRole('button', { name: 'Collapse menu' }).click();
  })
  .when('she expands the menu', async ({ page }) => {
    await page.getByRole('button', { name: 'Expand menu' }).click();
  })
  .then('the menu holds nothing but the way to expand it', async ({ page }) => {
    const menu = page.getByRole('complementary');
    await expect(menu.getByRole('button'), 'The buttons of the collapsed menu').toHaveCount(1);
    await expect(menu.getByRole('button'), 'The button of the collapsed menu').toHaveAccessibleName('Expand menu');
    await expect(menu.getByRole('link'), 'The links of the collapsed menu').toHaveCount(0);
    await expect(menu.locator('svg'), 'The icons of the collapsed menu').toHaveCount(1);
  });

async function inZone({ page }: Context, zone: string) {
  await page.getByLabel('Time zone').fill(zone);
  await page.getByLabel('Time zone').blur();
  await expect(page.getByRole('contentinfo'), 'The time zone named at the foot of the page').toHaveText(`Times are shown in ${zone}`);
}

async function takeEffect({ page }: Context, date: string) {
  await page.getByLabel('Effective from').fill(date);
  await page.getByLabel('Effective from').blur();
}

async function endOn({ page }: Context, date: string) {
  await endDate(page).fill(date);
  await endDate(page).blur();
}

async function endAt(context: Context, date: string, time: string) {
  await endOn(context, date);
  await endTime(context.page).fill(time);
  await endTime(context.page).blur();
}

function endDate(page: Page) {
  return page.getByLabel('Effective until', { exact: true });
}

function endTime(page: Page) {
  return page.getByLabel('Effective until time', { exact: true });
}

async function describe({ page }: Context, description: string) {
  await page.getByLabel('Description').fill(description);
}

async function start(context: Context, date: string) {
  await openWorkbook(context);
  await context.page.getByLabel('Effective from').fill(date);
  await context.page.getByLabel('Description').fill(DESCRIPTION);
}

async function draft({ page, filbyUi }: Context, change: Drafting) {
  const address = page.url();
  await page.goto('about:blank');
  await filbyUi.draft(change);
  await page.goto(address);
}

async function openWorkbook({ page, world }: Context) {
  await chooseWorkbook(page, environmentOf(world));
  await expect(page.getByRole('heading', { name: 'Workbook', exact: true }), 'The Workbook').toBeVisible();
}

async function turnTo({ page }: Context, name: string) {
  await tab(page, name).click();
  await expect(page.getByRole('tabpanel'), 'The entity on show').toHaveAccessibleName(name);
}

async function maximise({ page }: Context) {
  await page.getByRole('button', { name: 'Maximise', exact: true }).click();
}

async function tabTo(page: Page, target: Locator, name: string) {
  for (let presses = 0; presses < TAB_STOPS; presses++) {
    await page.keyboard.press(nextStop(page));
    if (await target.evaluate((element) => element === document.activeElement)) return;
  }
  throw new Error(`${name} was not reached in ${TAB_STOPS} presses of Tab`);
}

function nextStop(page: Page) {
  return page.context().browser()?.browserType().name() === 'webkit' ? 'Alt+Tab' : 'Tab';
}

function opener(page: Page, space: string) {
  return spaceOf(page, space).getByRole('button', { name: 'Edit', exact: true });
}

async function menuOf(page: Page, environment: Environment) {
  const space = spaceOf(page, environment.space);
  const opener = space.getByRole('button', { name: new RegExp(`^${environment.name}\\b`) });
  if ((await opener.getAttribute('aria-expanded')) === 'false') await opener.click();
  return space.getByRole('list', { name: environment.name });
}

function workbookIn(menu: Locator) {
  return menu.getByRole('link', { name: 'Workbook', exact: true });
}

function adder(page: Page) {
  return page.getByRole('combobox', { name: 'Add an entity' });
}

async function add(page: Page, name: string) {
  await adder(page).selectOption({ label: name });
  await expect(tab(page, name), `The tab ${name}`).toBeVisible();
  await expect(tab(page, name).getByRole('progressbar'), `The loading of ${name}`).toHaveCount(0);
}

async function tryToAdd({ page }: Context, name: string) {
  await adder(page).selectOption({ label: name });
}

async function offered(page: Page) {
  return (await adder(page).getByRole('option').allTextContents()).slice(1);
}

function tabs(page: Page) {
  return page.getByRole('tablist', { name: 'Entities' }).getByRole('tab');
}

function tab(page: Page, name: string) {
  return page.getByRole('tablist', { name: 'Entities' }).getByRole('tab', { name: new RegExp(`^${name}( Has changes| Has failures)?$`) });
}

async function boxOf(locator: Locator) {
  const box = await locator.boundingBox();
  if (!box) throw new Error('The tab is not on the page');
  return box;
}

function clipped(locator: Locator) {
  return locator.evaluate((element) => {
    const strip = element.closest('[role=tablist]')?.getBoundingClientRect();
    const box = element.parentElement?.getBoundingClientRect();
    return !strip || !box || box.left < strip.left - 1 || box.right > strip.right + 1;
  });
}

function positionOf(page: Page) {
  return page.getByRole('tablist', { name: 'Entities' }).evaluate((strip) => strip.scrollLeft);
}

function covered(page: Page) {
  return page.evaluate(() => {
    const points = [0.02, 0.25, 0.5, 0.75, 0.98].flatMap((across) => [0.02, 0.5, 0.98].map((down) => [innerWidth * across, innerHeight * down] as const));
    return points.filter(([x, y]) => !document.elementFromPoint(x, y)?.closest('.workbook')).map(([x, y]) => `${Math.round(x)},${Math.round(y)}`);
  });
}

function declarationOf(environment: Environment, name: string) {
  return (url: URL) => url.pathname.endsWith(`/servers/${environment.id}/admin/entities/${encodeURIComponent(name)}/v1`);
}
