import { expect } from '@playwright/test';

import { library } from '../library.js';
import { rowFor } from './tables.js';

export default library().then(/the row for (.+) has an? (.+) button/, async ({ page }, name, button) => {
  await expect(rowFor(page, name).getByRole('button', { name: button, exact: true })).toBeVisible();
});
