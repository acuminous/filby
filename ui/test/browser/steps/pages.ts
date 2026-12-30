import { expect } from '@playwright/test';

import { library } from '../library.js';

export default library()
  .given('I open $address', async ({ page }, address) => {
    await page.goto(address);
  })
  .when('I click the link $name', async ({ page }, name) => {
    await page.getByRole('link', { name, exact: true }).click();
  })
  .then('the address is $address', async ({ page }, address) => {
    await expect(page).toHaveURL(address);
  })
  .then('the heading is $text', async ({ page }, text) => {
    await expect(page.getByRole('heading', { level: 1 })).toHaveText(text);
  });
