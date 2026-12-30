import { expect } from '@playwright/test';

import type { Row } from '../support/dictionary.js';
import { library } from '../support/library.js';
import { timelineOf } from '../support/listings.js';

export default library().then('she sees its timeline, newest first\n$ChangeSets', async ({ page }, changeSets: Row[]) => {
  await expect.poll(() => timelineOf(page), { message: 'The change sets in the timeline, newest first' }).toEqual(changeSets);
});
