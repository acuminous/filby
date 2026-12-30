import { expect } from '@playwright/test';

import { library } from '../library.js';

export default library()
  .then('the request is $verb $address', async ({ page }, verb, address) => {
    await expect(page.locator('.request .verb')).toHaveText(verb);
    await expect(page.locator('.request .url')).toHaveText(`${process.env.FILBY_EXAMPLE_URL}${address}`);
  })
  .then('the response contains $text', async ({ page }, text) => {
    await expect(page.locator('main pre')).toContainText(text);
  });
