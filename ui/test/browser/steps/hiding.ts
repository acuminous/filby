import { expect } from '@playwright/test';

import { library } from '../support/library.js';

const REPORTS = ['cells $Refused, with $Count hidden column', 'cells $Refused, with $Count hidden columns', 'cell $Refused, with $Count hidden column', 'cell $Refused, with $Count hidden columns'];

export default library().then(
  REPORTS.map((report) => `the sheet reports $Count of $Count ${report}`),
  async ({ page }, done: number, cells: number, refused: string, hidden: number) => {
    await expect(page.getByRole('status', { name: 'Refused', exact: true }), `How many cells were ${refused}, and how many hidden columns were in the way`).toHaveText(`${done} of ${cells} ${cells === 1 ? 'cell' : 'cells'} ${refused} · ${hidden} ${hidden === 1 ? 'hidden column' : 'hidden columns'}`);
  },
);
