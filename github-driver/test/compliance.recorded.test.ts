import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { missingExtras, unmetNeeds } from '@filby/driver-interface';
import { createRecordedFixture } from './recorded-fixture.js';
import { recovery } from './recovery.js';
import { recorded } from './split.js';

const fixture = createRecordedFixture();

describe('The GitHub driver, replaying what GitHub answered when each case was recorded', () => {
  for (const { index, each } of [...recorded, ...recovery]) {
    it(each.name, async () => {
      await fixture.use(index, each);
      assert.deepEqual(missingExtras(each, fixture), []);
      assert.deepEqual(await unmetNeeds(each, fixture), []);
      await each.run(fixture);
      assert.deepEqual(fixture.unrecorded(), []);
    });
  }
});
