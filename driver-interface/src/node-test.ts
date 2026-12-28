import { describe, it } from 'node:test';
import { cases, missingExtras, unmetNeeds } from './cases.js';
import type { Fixture, StoreFixture } from './interface.js';
import { storeCases } from './store-cases.js';

export function registerCases(fixture: Fixture, suite = 'Filby driver contract') {
  describe(suite, () => {
    for (const each of cases) {
      it(each.name, async (context) => {
        if (!each.applies(await fixture.driver.capabilities())) return context.skip('Does not apply to what this driver can do');
        const [missing] = missingExtras(each, fixture);
        if (missing) return context.skip(`Needs ${missing} in the fixture`);
        const [unmet] = await unmetNeeds(each, fixture);
        if (unmet) return context.skip(`Needs ${unmet.access} on the ${unmet.server} server`);
        await each.run(fixture);
      });
    }
  });
}

export function registerStoreCases(fixture: StoreFixture, suite = 'Filby session store contract') {
  describe(suite, () => {
    for (const each of storeCases) it(each.name, () => each.run(fixture));
  });
}
