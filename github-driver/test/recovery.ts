import assert from 'node:assert/strict';
import type { Arrival, Case, Fixture } from '@filby/driver-interface';
import { Access, ChangeListing, ChangeType, ReleaseState } from '@filby/driver-interface';
import { accepted, ids } from './support.js';

const whole = { number: 1, size: 100 };

function arrival(author: Arrival['author'], level: number, name: string): Arrival {
  return { author, title: `Title of ${name}`, comment: `Comment on ${name}`, migrations: [{ namespace: 'default', level, name: `00${level}-${name}.yaml` }], changeTypes: [ChangeType.MIGRATIONS], packageVersion: '1.0.0' };
}

async function recovers(fixture: Fixture, later: boolean) {
  await fixture.reset();
  const { driver, servers } = fixture;
  const one = await fixture.signIn('one');
  const two = await fixture.signIn('two');
  const listed = async (listing: ChangeListing) => ids(accepted(await driver.listChanges({ session: one, server: servers.second, listing, page: whole })).items);
  const merged = async () => accepted(await driver.listReleases({ session: one, server: servers.second, state: ReleaseState.MERGED, page: whole })).items.map(({ id, unlinked }) => ({ id, unlinked: unlinked === true }));
  const a = await fixture.changeArrives(arrival('one', 1, 'a'));
  const b = await fixture.changeArrives(arrival('two', 2, 'b'));
  const c = await fixture.changeArrives(arrival('one', 3, 'c'));
  const before = await listed(ChangeListing.PRESENT);
  const squashed = accepted(await driver.proposeRelease({ session: one, server: servers.second, upTo: c }));
  assert.ok(fixture.releaseMergesUnlinked);
  await fixture.releaseMergesUnlinked(squashed.id);
  assert.deepEqual(await merged(), [{ id: squashed.id, unlinked: true }]);
  assert.deepEqual(await listed(ChangeListing.PRESENT), before);
  assert.deepEqual(await listed(ChangeListing.AVAILABLE), [c, b, a]);
  const carried = later ? [await fixture.changeArrives(arrival('two', 4, 'd')), c, b, a] : [c, b, a];
  const again = accepted(await driver.proposeRelease({ session: one, server: servers.second, upTo: carried[0] as string }));
  assert.deepEqual(ids(again.changes), carried);
  const approved = accepted(await driver.approveRelease({ session: two, server: servers.second, release: again.id }));
  assert.equal(approved.state, ReleaseState.APPROVED);
  const recovered = accepted(await driver.mergeRelease({ session: one, server: servers.second, release: again.id }));
  assert.equal(recovered.state, ReleaseState.MERGED);
  assert.notEqual(recovered.unlinked, true);
  assert.deepEqual(ids(recovered.changes), carried);
  assert.deepEqual(await merged(), [
    { id: again.id, unlinked: false },
    { id: squashed.id, unlinked: false },
  ]);
  assert.deepEqual(await listed(ChangeListing.PRESENT), [...carried, ...before]);
  assert.deepEqual(await listed(ChangeListing.AVAILABLE), []);
  assert.deepEqual(accepted(await driver.waiting({ session: one, server: servers.second })), { toPropose: false, toApprove: false, toMerge: false });
}

const needs = [Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.MERGE_RELEASE].map((access) => ({ server: 'second' as const, access }));

export const recovery: { index: number; each: Case }[] = [
  { index: 80, each: { name: 'A release that was squashed on GitHub is recovered by proposing the same changes again and merging them', applies: () => true, needs, extras: ['releaseMergesUnlinked'], run: (fixture) => recovers(fixture, false) } },
  { index: 82, each: { name: 'A release that was rebased on GitHub is recovered by proposing the same changes again and merging them', applies: () => true, needs, extras: ['releaseMergesUnlinked'], run: (fixture) => recovers(fixture, false) } },
  { index: 81, each: { name: 'A release that was squashed on GitHub is recovered by a later release that also carries a new change', applies: () => true, needs, extras: ['releaseMergesUnlinked'], run: (fixture) => recovers(fixture, true) } },
];
