import { expect } from '@playwright/test';

import { library } from '../library.js';

export default library()
  .when('I sign in as $userName', async ({ page }, userName) => {
    await page.getByRole('button', { name: /^Sign in to / }).click();
    await page.getByRole('textbox', { name: 'User name' }).fill(userName);
    await page.getByRole('textbox', { name: 'Password' }).fill(userName);
    await page.getByRole('button', { name: 'Sign in', exact: true }).click();
  })
  .then('I am signed in as $name', async ({ page }, name) => {
    await expect(page.getByRole('group', { name: 'Signed in' })).toContainText(name);
  });
