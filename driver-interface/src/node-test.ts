import { describe, it } from 'node:test';
import { cases, unmetNeeds } from './cases.js';
import type { Fixture } from './interface.js';

export function registerCases(fixture: Fixture, suite = 'Filby driver contract') {
  describe(suite, () => {
    for (const each of cases) {
      it(each.name, async (context) => {
        if (!each.applies(await fixture.driver.capabilities())) return context.skip('Does not apply to what this driver can do');
        const [unmet] = await unmetNeeds(each, fixture);
        if (unmet) return context.skip(`Needs ${unmet.access} on the ${unmet.server} server`);
        await each.run(fixture);
      });
    }
  });
}
