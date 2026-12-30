import { type Page, expect } from '@playwright/test';

import type { Person } from './holidayPark.js';

export async function signIn(page: Page, { userName, password }: Person) {
  await page.getByRole('button', { name: /^Sign in to / }).click();
  await page.getByRole('textbox', { name: 'User name' }).fill(userName);
  await page.getByRole('textbox', { name: 'Password' }).fill(password);
  await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  await expect(page.getByRole('group', { name: 'Signed in' }), 'She is signed in').toBeVisible();
}

export async function lapse(page: Page) {
  await page.context().clearCookies();
  await page.reload();
  await expect(page.getByRole('button', { name: /^Sign in to / }), 'She is offered the chance to sign in').toBeVisible();
}
