import { type Locator, type Page, expect } from '@playwright/test';

import type { Side, WindowSize } from '../support/dictionary.js';
import { library } from '../support/library.js';
import type { Context } from '../support/world.js';

const DRAGGED = 90;
const TOLERANCE = 1;
const ZOOM_STEPS = 6;

type Box = { left: number; right: number; top: number; bottom: number };

export default library()
  .given('her window is $WindowSize', async ({ page }, size: WindowSize) => {
    await page.setViewportSize(size);
  })
  .then(['the sheet has $Count rows', 'the sheet has $Count row'], async ({ page }, count: number) => {
    await expect(page.locator('.sheet-tally'), 'The number of rows in the sheet').toHaveText(count === 1 ? '1 row' : `${count} rows`);
  })
  .when('she scrolls to the end of the sheet', async ({ page }) => {
    await scroller(page).evaluate((element) => element.scrollTo({ top: element.scrollHeight }));
  })
  .when('she scrolls the sheet sideways to the end', async ({ page }) => {
    await scroller(page).evaluate((element) => element.scrollTo({ left: element.scrollWidth }));
  })
  .when('she goes to the last row with the keyboard', async ({ page }) => {
    await grid(page).focus();
    await page.keyboard.press('ControlOrMeta+ArrowDown');
  })
  .then('she sees row $RowNumber', async ({ page }, row: number) => {
    await expect.poll(() => rowInView(page, row), { message: `Whether row ${row} is in view beneath the headings` }).toBe(true);
  })
  .then('she does not see row $RowNumber', async ({ page }, row: number) => {
    await expect.poll(() => rowInView(page, row), { message: `Whether row ${row} is in view beneath the headings` }).toBe(false);
  })
  .then('she still sees the headings $Fields', async ({ page }, fields: string[]) => {
    for (const field of fields) await expect.poll(() => columnInView(page, field), { message: `Whether the heading ${field} is in view` }).toBe(true);
    const [frame, first] = [await boxOf(scroller(page)), await boxOf(heading(page, fields[0] as string))];
    expect(Math.abs(first.top - frame.top), 'How far the headings are from the top of the sheet').toBeLessThanOrEqual(TOLERANCE);
  })
  .then('the cell she is on is in row $RowNumber', async ({ page }, row: number) => {
    await expect(grid(page).locator('td.active'), 'The cell she is on').toHaveAttribute('data-r', String(row - 1));
  })
  .given('she has dragged the edge of the $Field heading to the right', widen)
  .when('she drags the edge of the $Field heading to the right', widen)
  .when('she double clicks the edge of the $Field heading', async ({ page }, field: string) => {
    await edge(page, field).dblclick();
  })
  .then('the $Field column is wider than the $Field column', async ({ page }, wider: string, narrower: string) => {
    await expect.poll(() => excess(page, wider, narrower), { message: `How much wider ${wider} is than ${narrower}` }).toBeGreaterThan(TOLERANCE);
  })
  .then('the $Field column is narrower than the $Field column', async ({ page }, narrower: string, wider: string) => {
    await expect.poll(() => excess(page, wider, narrower), { message: `How much narrower ${narrower} is than ${wider}` }).toBeGreaterThan(TOLERANCE);
  })
  .then('the $Field column shows the whole of $CellText', async ({ page }, field: string, text: string) => {
    const cell = (await column(page, field)).filter({ hasText: text });
    await expect(cell, `The cell holding ${text}`).toHaveCount(1);
    const cut = () => cell.evaluate((element) => element.scrollWidth - element.clientWidth);
    await expect.poll(cut, { message: `How much of ${text} the column cuts off` }).toBeLessThanOrEqual(0);
    const spare = async () => (await widthOf(page, field)) - (await cell.evaluate(textWidth));
    await expect.poll(spare, { message: `The room the ${field} column leaves beside ${text}` }).toBeLessThan(DRAGGED);
  })
  .given('she has stopped freezing the keys', async ({ page }) => {
    await page.getByRole('switch', { name: 'Freeze keys' }).uncheck();
  })
  .then('she sees the $Field column', async ({ page }, field: string) => {
    await expect.poll(() => columnInView(page, field), { message: `Whether the ${field} column is in view` }).toBe(true);
  })
  .then('she does not see the $Field column', async ({ page }, field: string) => {
    await expect.poll(() => columnInView(page, field), { message: `Whether the ${field} column is in view` }).toBe(false);
  })
  .then(['she is told that there are $Count more columns to the $Side', 'she is told that there is $Count more column to the $Side'], async ({ page }, count: number, side: Side) => {
    await expect(arrow(page, side), `The arrow to the ${side}`).toHaveText(String(count));
  })
  .when('she follows the arrow to the $Side', async ({ page }, side: Side) => {
    await arrow(page, side).click();
  })
  .given('she has hidden the $Field column', async ({ page }, field: string) => {
    await (await column(page, field)).first().click();
    await page.getByRole('button', { name: 'Hide column', exact: true }).click();
  })
  .when('she shows the hidden columns', async ({ page }) => {
    await page.getByRole('button', { name: /^Show \d+ hidden$/ }).click();
  })
  .then('the sheet has a $Field column', async ({ page }, field: string) => {
    await expect(heading(page, field), `The heading ${field}`).toHaveCount(1);
  })
  .then('the sheet has no $Field column', async ({ page }, field: string) => {
    await expect(grid(page).getByRole('columnheader').first(), 'The first heading of the sheet').toBeVisible();
    await expect(heading(page, field), `The heading ${field}`).toHaveCount(0);
  })
  .given('she has zoomed the sheet to $Zoom', zoom)
  .when('she zooms the sheet to $Zoom', zoom)
  .then('the sheet is zoomed to $Zoom', async ({ page }, level: number) => {
    await expect(page.locator('.sheet-level'), 'The zoom of the sheet').toHaveText(`${level}%`);
  })
  .given('she has opened the page again', openAgain)
  .when('she opens the page again', openAgain)
  .then('each heading is over its column', async ({ page }) => {
    const headings = await grid(page).locator('thead th[data-c]').all();
    expect(headings.length, 'The number of headings').toBeGreaterThan(0);
    for (const [index, each] of headings.entries()) {
      const [above, below] = [await boxOf(each), await boxOf(grid(page).locator(`td[data-r="0"][data-c="${index}"]`))];
      if (below.left > (await boxOf(scroller(page))).right) continue;
      expect(Math.abs(above.left - below.left), `How far heading ${index + 1} is from the left of its column`).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(above.right - below.right), `How far heading ${index + 1} is from the right of its column`).toBeLessThanOrEqual(TOLERANCE);
    }
  })
  .then('each row number is beside its row', async ({ page }) => {
    const numbers = await grid(page).locator('tbody th[data-r]').all();
    expect(numbers.length, 'The number of row numbers').toBeGreaterThan(0);
    for (const [index, each] of numbers.entries()) {
      const [beside, cell] = [await boxOf(each), await boxOf(grid(page).locator(`td[data-r="${index}"][data-c="0"]`))];
      expect(Math.abs(beside.top - cell.top), `How far row number ${index + 1} is from the top of its row`).toBeLessThanOrEqual(TOLERANCE);
      expect(Math.abs(beside.bottom - cell.bottom), `How far row number ${index + 1} is from the bottom of its row`).toBeLessThanOrEqual(TOLERANCE);
    }
    const [headings, first] = [await boxOf(grid(page).locator('thead tr')), await boxOf(numbers[0] as Locator)];
    expect(Math.abs(headings.bottom - first.top), 'The gap between the headings and the first row').toBeLessThanOrEqual(TOLERANCE);
  });

async function widen({ page }: Context, field: string) {
  const { left, right, top, bottom } = await boxOf(edge(page, field));
  const [across, down] = [(left + right) / 2, (top + bottom) / 2];
  await page.mouse.move(across, down);
  await page.mouse.down();
  await page.mouse.move(across + DRAGGED, down, { steps: 6 });
  await page.mouse.up();
}

async function zoom({ page }: Context, level: number) {
  const shown = async () => Number.parseInt(await page.locator('.sheet-level').innerText(), 10);
  for (let step = 0; step < ZOOM_STEPS && (await shown()) !== level; step++) {
    await page.getByRole('button', { name: (await shown()) < level ? 'Zoom in' : 'Zoom out', exact: true }).click();
  }
  await expect(page.locator('.sheet-level'), 'The zoom of the sheet').toHaveText(`${level}%`);
}

function grid(page: Page) {
  return page.getByRole('tabpanel').getByRole('grid');
}

function scroller(page: Page) {
  return page.locator('.sheet-scroller');
}

function heading(page: Page, field: string) {
  return grid(page).getByRole('columnheader', { name: field, exact: true });
}

function edge(page: Page, field: string) {
  return grid(page).getByRole('button', { name: `Resize ${field}`, exact: true });
}

function arrow(page: Page, side: Side) {
  return page.locator(`.sheet-more.${side}`);
}

async function column(page: Page, field: string) {
  const index = await heading(page, field).getAttribute('data-c');
  return grid(page).locator(`td[data-c="${index}"]`);
}

async function widthOf(page: Page, field: string) {
  const { left, right } = await boxOf(heading(page, field));
  return right - left;
}

async function excess(page: Page, wider: string, narrower: string) {
  return (await widthOf(page, wider)) - (await widthOf(page, narrower));
}

async function rowInView(page: Page, row: number) {
  const number = grid(page).locator(`tbody th[data-r="${row - 1}"]`);
  if ((await number.count()) === 0) return false;
  const [frame, headings, box] = [await boxOf(scroller(page)), await boxOf(grid(page).locator('thead tr')), await boxOf(number)];
  return box.top >= headings.bottom - TOLERANCE && box.bottom <= frame.bottom + TOLERANCE;
}

async function columnInView(page: Page, field: string) {
  const [frame, box, corner] = [await boxOf(scroller(page)), await boxOf(heading(page, field)), await boxOf(grid(page).locator('thead th.corner'))];
  const within = box.left >= corner.right - TOLERANCE && box.right <= frame.right + TOLERANCE && box.top >= frame.top - TOLERANCE && box.bottom <= frame.bottom;
  return within && (await heading(page, field).evaluate(onTop));
}

function onTop(element: Element) {
  const { left, right, top, bottom } = element.getBoundingClientRect();
  return [left + 3, right - 12].every((across) => element.contains(document.elementFromPoint(across, (top + bottom) / 2)));
}

function textWidth(element: Element) {
  const range = document.createRange();
  range.selectNodeContents(element);
  return range.getBoundingClientRect().width;
}

async function boxOf(locator: Locator): Promise<Box> {
  return locator.evaluate((element) => {
    const { left, right, top, bottom } = element.getBoundingClientRect();
    return { left, right, top, bottom };
  });
}

async function openAgain({ page }: Context) {
  await page.reload();
}
