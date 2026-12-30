import { type Locator, type Page, expect } from '@playwright/test';

import type { Row } from './dictionary.js';

type Options = { rows?: string };

const TIMELINE = { id: '.id', description: 'b', effective: '.when time' };

export async function expectRows(table: Locator, expected: Row[], message: string, options?: Options) {
  await expect.poll(() => rowsOf(table, columnsOf(expected), options), { message }).toEqual(expected);
}

export async function expectRowsAmong(table: Locator, count: number, expected: Row[], message: string) {
  await expect.poll(() => rowsOf(table, columnsOf(expected)), { message }).toEqual(expect.arrayContaining(expected));
  await expect(rowsIn(table), message).toHaveCount(count);
}

export function rowsIn(table: Locator, { rows = 'tr' }: Options = {}) {
  return table.locator(`:scope > tbody > ${rows}`);
}

export function rowNamed(table: Locator, name: string) {
  return rowsIn(table).filter({ has: table.page().locator('.name, .ref').getByText(name, { exact: true }) });
}

export async function cellOf(table: Locator, row: Locator, column: string) {
  await expect.poll(() => headingsOf(table), { message: `The columns, which include ${column}` }).toContain(column);
  return row.locator(':scope > td').nth((await headingsOf(table)).indexOf(column));
}

export async function timelineOf(page: Page): Promise<Row[]> {
  const entries = await page.locator('main .history > li').evaluateAll((entries: Element[], parts: typeof TIMELINE) => entries.map((entry) => Object.values(parts).map((part) => (entry.querySelector(part)?.textContent ?? '').trim())), TIMELINE);
  return entries.map(([id = '', description = '', effective = '']) => ({ 'Change set': id.replace(/^#/, ''), Description: description, 'Effective from': effective.replace(' at ', ', ') }));
}

function headingsOf(table: Locator) {
  return table.locator(':scope > thead th').evaluateAll((cells) => cells.map((cell) => (cell.firstChild?.textContent ?? '').trim()));
}

async function rowsOf(table: Locator, columns: string[], options?: Options): Promise<Row[]> {
  const headings = await headingsOf(table);
  const missing = columns.filter((column) => !headings.includes(column));
  if (missing.length > 0) return [{ missing: `There is no ${missing.join(' or ')} column among ${headings.filter(Boolean).join(', ')}` }];
  return rowsIn(table, options).evaluateAll((rows, { headings, columns }) => rows.map((row) => Object.fromEntries(columns.map((column) => [column, ((row.children[headings.indexOf(column)] as HTMLElement).innerText ?? '').replace(/\s+/g, ' ').trim()]))), { headings, columns });
}

function columnsOf(expected: Row[]) {
  return Object.keys(expected[0] ?? {});
}
