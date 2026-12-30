import type { Locator, Page } from '@playwright/test';

import type { SheetCell } from './dictionary.js';

export function sheet(page: Page) {
  return page.getByRole('tabpanel').getByRole('grid');
}

export function rowsWith(page: Page, key: string) {
  return sheet(page).locator('td[data-c="0"]').getByText(key, { exact: true });
}

export async function rowOf(page: Page, key: string) {
  return Number(await rowsWith(page, key).getAttribute('data-r'));
}

export async function numberOf(page: Page, key: string) {
  return sheet(page).locator(`tbody th[data-r="${await rowOf(page, key)}"]`);
}

export async function cellAt(page: Page, { field, key }: SheetCell): Promise<Locator> {
  const column = await sheet(page).getByRole('columnheader', { name: field, exact: true }).getAttribute('data-c');
  return sheet(page).locator(`td[data-r="${await rowOf(page, key)}"][data-c="${column}"]`);
}
