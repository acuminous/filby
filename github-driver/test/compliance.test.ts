import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { cases, missingExtras, unmetNeeds } from '@filby/driver-interface';
import { awaitsTheNextRecording, inapplicable, needsACodeThatNobodyEntered, needsADraftBeforeAnyChange, needsAReleaseToAServerWithNothing, needsTwoInstances, recorded, standIn } from './split.js';
import { createFixture } from './support.js';

const fixture = createFixture();

describe('The GitHub driver, against a stand-in for GitHub where a recording cannot reach', () => {
  for (const each of cases.filter(({ name }) => standIn.includes(name))) {
    it(each.name, async () => {
      assert.deepEqual(missingExtras(each, fixture), []);
      assert.deepEqual(await unmetNeeds(each, fixture), []);
      await each.run(fixture);
    });
  }
});

describe('The compliance cases', () => {
  it('each run from a recording, run against the stand-in or do not apply to the driver', async () => {
    const capabilities = await fixture.driver.capabilities();
    assert.equal(cases.length, 105);
    assert.deepEqual(
      cases.filter((each) => !each.applies(capabilities)).map(({ name }) => name),
      inapplicable,
    );
    assert.deepEqual([...recorded.map(({ each }) => each.name), ...standIn, ...inapplicable].sort(), cases.map(({ name }) => name).sort());
    assert.deepEqual([recorded.length, standIn.length, inapplicable.length], [49, 24, 32]);
  });

  it('run against the stand-in only where GitHub cannot hold what the case asks for, where two instances share a session store, or until the case is recorded', () => {
    assert.deepEqual([needsACodeThatNobodyEntered.length, needsADraftBeforeAnyChange.length, needsAReleaseToAServerWithNothing.length, needsTwoInstances.length, awaitsTheNextRecording.length], [1, 4, 10, 4, 5]);
  });
});
