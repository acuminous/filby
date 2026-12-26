import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Driver } from '@filby/driver-interface';
import { Access, ChangeListing, DraftState, RefusalReason, ReleaseState } from '@filby/driver-interface';
import type { Configuration, Seed } from '../src/index.js';
import { createDriver } from '../src/index.js';
import { accepted, configured, everyDraftAccess, everyReleaseAccess, ids, page, quiet, refused, seeded, signIn } from './support.js';

const all = { Staging: everyDraftAccess, Production: everyReleaseAccess };
const configuration = configured({ users: { ada: all, ben: all } });
const ada = { id: 'ada', name: 'Ada Example' };
const ben = { id: 'ben', name: 'Ben Example' };
const approvedAt = '2027-01-02T03:04:05.000Z';
const clock = { ...quiet, now: () => new Date(approvedAt) };

async function changes(driver: Driver, session: string, server: string, listing: ChangeListing) {
  return accepted(await driver.listChanges({ session, server, listing, page })).items;
}

describe('A driver created with a seed', () => {
  it('has the changes of each server, newest first, with the date each reached it', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    const staging = await changes(driver, session, 'Staging', ChangeListing.PRESENT);
    const production = await changes(driver, session, 'Production', ChangeListing.PRESENT);
    assert.deepEqual(ids(staging), ['catalogue', 'parks', 'webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(production), ['webhook-handler', 'vat-rates']);
    assert.deepEqual(staging[3], {
      id: 'vat-rates',
      title: 'Initial VAT rates',
      comment: 'The rates from 2020',
      migrations: [{ namespace: 'default', level: 1, name: '0001.initial-vat-rates.yaml' }],
      changeTypes: ['MIGRATIONS'],
      link: 'https://changes.example.com/1',
      author: ada,
      approver: ben,
      approvedAt: '2026-11-01T09:00:00.000Z',
      since: '2026-11-01T09:00:00.000Z',
    });
    assert.deepEqual(production[1], { ...staging[3], since: '2026-11-03T09:00:00.000Z', release: { proposer: ben, proposedAt: '2026-11-03T09:00:00.000Z', approvals: [{ approver: ada, approvedAt: '2026-11-03T09:00:00.000Z' }], merger: ada } });
    assert.deepEqual(production[0], { id: 'webhook-handler', title: 'Handle park webhooks', comment: 'Code only', migrations: [], changeTypes: ['CODE'], author: ben, since: '2026-11-12T09:00:00.000Z', release: { proposer: ada, proposedAt: '2026-11-12T09:00:00.000Z', approvals: [{ approver: ben, approvedAt: '2026-11-12T09:00:00.000Z' }], merger: ben } });
    for (const change of staging) assert.equal('release' in change, false);
  });

  it('offers a server the changes that its upstream has and it lacks', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    const available = await changes(driver, session, 'Production', ChangeListing.AVAILABLE);
    assert.deepEqual(ids(available), ['catalogue', 'parks']);
    assert.deepEqual(
      available.map((change) => change.since),
      ['2026-12-05T09:00:00.000Z', '2026-12-01T09:00:00.000Z'],
    );
    assert.deepEqual(available[1]?.migrations, [
      { namespace: 'default', level: 2, name: '0002.parks.yaml' },
      { namespace: 'prices', level: 1, name: '0001.prices.yaml', link: 'https://changes.example.com/3/prices' },
    ]);
    assert.deepEqual(await changes(driver, session, 'Staging', ChangeListing.AVAILABLE), []);
  });

  it('has the drafts of the first server, in draft and proposed', async () => {
    const driver = createDriver(configured({ nobody: { Staging: [Access.READ_DRAFTS] } }), seeded(), quiet);
    assert.deepEqual(accepted(await driver.listDrafts({ server: 'Staging', page })), {
      more: false,
      items: [
        {
          id: 'summer-offers',
          title: 'Summer offers',
          comment: 'Offers for 2027',
          migrations: [{ namespace: 'default', level: 5, name: '0005.summer-offers.yaml' }],
          changeTypes: ['MIGRATIONS'],
          link: 'https://changes.example.com/drafts/5',
          state: DraftState.PROPOSED,
          author: ben,
          preparedAt: '2026-12-11T09:00:00.000Z',
          proposer: ada,
          proposedAt: '2026-12-12T09:00:00.000Z',
        },
        {
          id: 'opening-dates',
          title: 'Park opening dates',
          comment: 'Dates for 2027',
          migrations: [{ namespace: 'default', level: 4, name: '0004.park-opening-dates.yaml' }],
          changeTypes: ['MIGRATIONS'],
          state: DraftState.DRAFT,
          author: ada,
          preparedAt: '2026-12-10T09:00:00.000Z',
        },
      ],
    });
  });

  it('has the proposed release, which carries the chosen change and the available changes before it', async () => {
    const seed = seeded();
    const driver = createDriver(configured({ nobody: { Production: [Access.READ_CHANGES] }, users: { ada: all } }), { ...seed, releases: [{ id: 'release-to-production', server: 'Production', upTo: 'catalogue', proposer: 'ben', proposedAt: '2026-12-06T09:00:00.000Z' }] }, quiet);
    const available = await changes(driver, await signIn(driver, 'ada'), 'Production', ChangeListing.AVAILABLE);
    assert.deepEqual(accepted(await driver.listReleases({ server: 'Production', page })), {
      more: false,
      items: [{ id: 'release-to-production', server: 'Production', state: ReleaseState.PROPOSED, changes: available, proposer: ben, proposedAt: '2026-12-06T09:00:00.000Z', approvals: [] }],
    });
    assert.deepEqual(ids(available), ['catalogue', 'parks']);
  });

  it('takes when a release was proposed and approved, and who merged it, from the seed, and otherwise the date the change reached the server and the approver', async () => {
    const stated = seeded();
    Object.assign(stated.changes?.[0]?.releasedBy?.Production ?? {}, { proposedAt: '2026-11-02T09:00:00.000Z', approvedAt: '2026-11-02T15:00:00.000Z', merger: 'ben' });
    const driver = createDriver(configuration, stated, clock);
    const production = await changes(driver, await signIn(driver, 'ada'), 'Production', ChangeListing.PRESENT);
    assert.deepEqual(production.at(-1)?.release, { proposer: ben, proposedAt: '2026-11-02T09:00:00.000Z', approvals: [{ approver: ada, approvedAt: '2026-11-02T15:00:00.000Z' }], merger: ben });
  });

  it('answers where a seeded migration came from, on every server that has it', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    const origin = {
      migration: { namespace: 'default', level: 1, name: '0001.initial-vat-rates.yaml' },
      author: ada,
      authoredAt: '2026-11-01T09:00:00.000Z',
      approver: ben,
      approvedAt: '2026-11-01T09:00:00.000Z',
      link: 'https://changes.example.com/1',
    };
    assert.deepEqual(accepted(await driver.getOrigin({ session, server: 'Staging', namespace: 'default', level: 1 })), origin);
    assert.deepEqual(accepted(await driver.getOrigin({ session, server: 'Production', namespace: 'default', level: 1 })), { ...origin, release: { proposer: ben, proposedAt: '2026-11-03T09:00:00.000Z', approvals: [{ approver: ada, approvedAt: '2026-11-03T09:00:00.000Z' }], merger: ada } });
    assert.deepEqual(accepted(await driver.getOrigin({ session, server: 'Staging', namespace: 'default', level: 3 })), {
      migration: { namespace: 'default', level: 3, name: '0003.catalogue-2027.yaml' },
      author: ben,
      authoredAt: '2026-12-05T09:00:00.000Z',
    });
    refused(await driver.getOrigin({ session, server: 'Production', namespace: 'default', level: 3 }), RefusalReason.NOT_FOUND);
    refused(await driver.getOrigin({ session, server: 'Staging', namespace: 'default', level: 4 }), RefusalReason.NOT_FOUND);
  });

  it('is empty when no seed is given', async () => {
    const driver = createDriver(configuration, undefined, quiet);
    const session = await signIn(driver, 'ada');
    assert.deepEqual(accepted(await driver.listDrafts({ session, server: 'Staging', page })), { items: [], more: false });
    assert.deepEqual(accepted(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page })), { items: [], more: false });
    assert.deepEqual(accepted(await driver.listReleases({ session, server: 'Production', page })), { items: [], more: false });
  });

  it('starts from the seed again when it is created again', async () => {
    const seed = seeded();
    const used = createDriver(configuration, seed, quiet);
    const session = await signIn(used, 'ben');
    accepted(await used.approveRelease({ session, server: 'Production', release: 'release-to-production' }));
    accepted(await used.proposeDraft({ session, server: 'Staging', draft: 'opening-dates' }));
    accepted(await used.approveDraft({ session, server: 'Staging', draft: 'opening-dates' }));

    const fresh = createDriver(configuration, seed, quiet);
    refused(await fresh.whoAmI({ session }), RefusalReason.NOT_SIGNED_IN);
    const again = await signIn(fresh, 'ben');
    assert.deepEqual(ids(await changes(fresh, again, 'Production', ChangeListing.PRESENT)), ['webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(await changes(fresh, again, 'Staging', ChangeListing.PRESENT)), ['catalogue', 'parks', 'webhook-handler', 'vat-rates']);
    assert.deepEqual(
      accepted(await fresh.listDrafts({ session: again, server: 'Staging', page })).items.map((draft) => [draft.id, draft.state]),
      [
        ['summer-offers', DraftState.PROPOSED],
        ['opening-dates', DraftState.DRAFT],
      ],
    );
    assert.equal(accepted(await fresh.listReleases({ session: again, server: 'Production', page })).items[0]?.state, ReleaseState.PROPOSED);
  });

  it('keeps its own copy of the configuration and the seed', async () => {
    const seed = seeded();
    const copy: Configuration = structuredClone(configuration);
    const driver = createDriver(copy, seed, quiet);
    const session = await signIn(driver, 'ada');
    seed.changes.length = 0;
    seed.drafts.length = 0;
    copy.users.length = 0;
    copy.access = {};
    assert.deepEqual(await driver.access({ session, server: 'Staging' }), everyDraftAccess);
    assert.equal((await changes(driver, session, 'Staging', ChangeListing.PRESENT)).length, 4);
    assert.equal(accepted(await driver.listDrafts({ session, server: 'Staging', page })).items.length, 2);
    await signIn(driver, 'ben');
  });

  it('cannot be altered through an answer', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    const [change] = await changes(driver, session, 'Staging', ChangeListing.PRESENT);
    if (!change) assert.fail('Expected a change');
    change.title = 'Altered';
    change.author.name = 'Altered';
    change.migrations.length = 0;
    const [again] = await changes(driver, session, 'Staging', ChangeListing.PRESENT);
    assert.equal(again?.title, 'Catalogue 2027');
    assert.deepEqual(again?.author, ben);
    assert.equal(again?.migrations.length, 1);
    assert.deepEqual(accepted(await driver.whoAmI({ session })), ada);
  });
});

describe('Approving and merging what a seed holds', () => {
  it('turns a proposed draft into a change on the first server, with the same identifier', async () => {
    const driver = createDriver(configuration, seeded(), clock);
    const session = await signIn(driver, 'ada');
    accepted(await driver.approveDraft({ session, server: 'Staging', draft: 'summer-offers' }));
    const change = accepted(await driver.mergeDraft({ session, server: 'Staging', draft: 'summer-offers' }));
    assert.deepEqual(change, {
      id: 'summer-offers',
      title: 'Summer offers',
      comment: 'Offers for 2027',
      migrations: [{ namespace: 'default', level: 5, name: '0005.summer-offers.yaml' }],
      changeTypes: ['MIGRATIONS'],
      link: 'https://changes.example.com/drafts/5',
      author: ben,
      approver: ada,
      approvedAt,
      since: approvedAt,
    });
    assert.deepEqual(ids(await changes(driver, session, 'Staging', ChangeListing.PRESENT)), ['summer-offers', 'catalogue', 'parks', 'webhook-handler', 'vat-rates']);
    assert.deepEqual(ids(await changes(driver, session, 'Production', ChangeListing.AVAILABLE)), ['summer-offers', 'catalogue', 'parks']);
    assert.deepEqual(accepted(await driver.getOrigin({ session, server: 'Staging', namespace: 'default', level: 5 })), {
      migration: { namespace: 'default', level: 5, name: '0005.summer-offers.yaml' },
      author: ben,
      authoredAt: '2026-12-11T09:00:00.000Z',
      approver: ada,
      approvedAt,
      link: 'https://changes.example.com/drafts/5',
    });
  });

  it('puts the changes of a proposed release on its server, dated when it was merged', async () => {
    const driver = createDriver(configuration, seeded(), clock);
    const session = await signIn(driver, 'ben');
    assert.equal(accepted(await driver.approveRelease({ session, server: 'Production', release: 'release-to-production' })).state, ReleaseState.APPROVED);
    const release = accepted(await driver.mergeRelease({ session: await signIn(driver, 'ada'), server: 'Production', release: 'release-to-production' }));
    assert.equal(release.state, ReleaseState.MERGED);
    assert.deepEqual(release.approvals, [{ approver: ben, approvedAt }]);
    assert.deepEqual(release.merger, ada);
    assert.equal(release.mergedAt, approvedAt);
    assert.equal(release.link, 'https://changes.example.com/releases/1');
    assert.deepEqual(ids(release.changes), ['parks']);
    const present = await changes(driver, session, 'Production', ChangeListing.PRESENT);
    assert.deepEqual(
      present.map((change) => [change.id, change.since]),
      [
        ['parks', approvedAt],
        ['webhook-handler', '2026-11-12T09:00:00.000Z'],
        ['vat-rates', '2026-11-03T09:00:00.000Z'],
      ],
    );
    assert.deepEqual(present[0]?.approver, ben);
    assert.deepEqual(
      present.map((change) => change.release),
      [
        { proposer: ada, proposedAt: '2026-12-06T09:00:00.000Z', approvals: [{ approver: ben, approvedAt }], merger: ada },
        { proposer: ada, proposedAt: '2026-11-12T09:00:00.000Z', approvals: [{ approver: ben, approvedAt: '2026-11-12T09:00:00.000Z' }], merger: ben },
        { proposer: ben, proposedAt: '2026-11-03T09:00:00.000Z', approvals: [{ approver: ada, approvedAt: '2026-11-03T09:00:00.000Z' }], merger: ada },
      ],
    );
    for (const change of release.changes) assert.equal('release' in change, false);
    assert.deepEqual(ids(await changes(driver, session, 'Production', ChangeListing.AVAILABLE)), ['catalogue']);
    const origin = accepted(await driver.getOrigin({ session, server: 'Production', namespace: 'prices', level: 1 }));
    assert.equal(origin.authoredAt, '2026-12-01T09:00:00.000Z');
    assert.deepEqual(origin.release, { proposer: ada, proposedAt: '2026-12-06T09:00:00.000Z', approvals: [{ approver: ben, approvedAt }], merger: ada });
  });
});

describe('What the driver creates', () => {
  it('is dated by its clock', async () => {
    const driver = createDriver(configuration, seeded(), clock);
    const session = await signIn(driver, 'ben');
    assert.equal(accepted(await driver.proposeDraft({ session, server: 'Staging', draft: 'opening-dates' })).proposedAt, approvedAt);
    accepted(await driver.withdrawRelease({ session, server: 'Production', release: 'release-to-production' }));
    assert.equal(accepted(await driver.proposeRelease({ session, server: 'Production', upTo: 'catalogue' })).proposedAt, approvedAt);
  });

  it('is dated now when no clock is given', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ben');
    const before = Date.now();
    const proposedAt = accepted(await driver.proposeDraft({ session, server: 'Staging', draft: 'opening-dates' })).proposedAt;
    assert.ok(proposedAt && Date.parse(proposedAt) >= before && Date.parse(proposedAt) <= Date.now());
  });

  it('never takes an identifier that the seed already uses', async () => {
    const seed: Seed = { ...seeded(), releases: [{ id: 'release-1', server: 'Production', upTo: 'parks', proposer: 'ada', proposedAt: '2026-12-06T09:00:00.000Z' }] };
    const driver = createDriver(configuration, seed, quiet);
    const session = await signIn(driver, 'ben');
    accepted(await driver.withdrawRelease({ session, server: 'Production', release: 'release-1' }));
    const second = accepted(await driver.proposeRelease({ session, server: 'Production', upTo: 'parks' }));
    assert.equal(second.id, 'release-2');
    accepted(await driver.withdrawRelease({ session, server: 'Production', release: second.id }));
    assert.equal(accepted(await driver.proposeRelease({ session, server: 'Production', upTo: 'parks' })).id, 'release-3');
  });
});

describe('A pipeline of three servers', () => {
  const servers = [{ name: 'Development' }, { name: 'Staging', upstream: 'Development' }, { name: 'Production', upstream: 'Staging' }];
  const three: Configuration = { ...configuration, servers, access: { users: { ada: { Development: everyDraftAccess, Staging: everyReleaseAccess, Production: everyReleaseAccess }, ben: { Development: everyDraftAccess, Staging: everyReleaseAccess, Production: everyReleaseAccess } } } };

  it('carries a change one server at a time', async () => {
    const [draft] = seeded().drafts;
    if (!draft) assert.fail('Expected a draft');
    const driver = createDriver(three, { drafts: [{ ...draft, server: 'Development' }] }, quiet);
    const one = await signIn(driver, 'ada');
    const two = await signIn(driver, 'ben');
    accepted(await driver.proposeDraft({ session: one, server: 'Development', draft: draft.id }));
    accepted(await driver.approveDraft({ session: two, server: 'Development', draft: draft.id }));
    accepted(await driver.mergeDraft({ session: one, server: 'Development', draft: draft.id }));
    const offeredToStaging = await changes(driver, one, 'Staging', ChangeListing.AVAILABLE);
    assert.deepEqual(ids(offeredToStaging), [draft.id]);
    assert.equal('release' in (offeredToStaging[0] ?? {}), false);
    assert.deepEqual(await changes(driver, one, 'Production', ChangeListing.AVAILABLE), []);
    refused(await driver.proposeRelease({ session: one, server: 'Production', upTo: draft.id }), RefusalReason.NOT_FOUND);
    const toStaging = accepted(await driver.proposeRelease({ session: one, server: 'Staging', upTo: draft.id }));
    assert.equal('release' in (toStaging.changes[0] ?? {}), false);
    const approvedToStaging = accepted(await driver.approveRelease({ session: two, server: 'Staging', release: toStaging.id }));
    assert.equal('release' in (approvedToStaging.changes[0] ?? {}), false);
    accepted(await driver.mergeRelease({ session: two, server: 'Staging', release: toStaging.id }));
    assert.deepEqual(ids(await changes(driver, one, 'Production', ChangeListing.AVAILABLE)), [draft.id]);
    const toProduction = accepted(await driver.proposeRelease({ session: two, server: 'Production', upTo: draft.id }));
    assert.deepEqual(ids(accepted(await driver.listReleases({ session: one, server: 'Staging', page })).items), [toStaging.id]);
    assert.deepEqual(ids(accepted(await driver.listReleases({ session: one, server: 'Production', page })).items), [toProduction.id]);
    const offeredToProduction = [...toProduction.changes, ...(await changes(driver, one, 'Production', ChangeListing.AVAILABLE))];
    assert.equal(offeredToProduction.length, 2);
    for (const change of offeredToProduction) {
      assert.deepEqual([change.release?.proposer, change.release?.approvals.map(({ approver }) => approver), change.release?.merger], [ada, [ben], ben]);
      assert.deepEqual([change.author, change.approver], [ada, ben]);
    }
    refused(await driver.getOrigin({ session: one, server: 'Production', namespace: 'default', level: 4 }), RefusalReason.NOT_FOUND);
    assert.deepEqual(accepted(await driver.getOrigin({ session: one, server: 'Staging', namespace: 'default', level: 4 })).release, offeredToProduction[0]?.release);
    assert.equal('release' in accepted(await driver.getOrigin({ session: one, server: 'Development', namespace: 'default', level: 4 })), false);
    accepted(await driver.approveRelease({ session: one, server: 'Production', release: toProduction.id }));
    accepted(await driver.mergeRelease({ session: one, server: 'Production', release: toProduction.id }));
    const [onDevelopment] = await changes(driver, one, 'Development', ChangeListing.PRESENT);
    const [onStaging] = await changes(driver, one, 'Staging', ChangeListing.PRESENT);
    const [onProduction] = await changes(driver, one, 'Production', ChangeListing.PRESENT);
    assert.equal(onDevelopment?.release, undefined);
    assert.deepEqual([onStaging?.release?.proposer, onStaging?.release?.approvals[0]?.approver], [ada, ben]);
    assert.deepEqual([onProduction?.release?.proposer, onProduction?.release?.approvals[0]?.approver], [ben, ada]);
    assert.deepEqual([onProduction?.author, onProduction?.approver], [ada, ben]);
    assert.deepEqual(accepted(await driver.getOrigin({ session: one, server: 'Production', namespace: 'default', level: 4 })).release, onProduction?.release);
    assert.deepEqual(accepted(await driver.listReleases({ session: one, server: 'Production', page })).items[0]?.changes[0]?.release, onStaging?.release);
    assert.deepEqual(ids(await changes(driver, one, 'Production', ChangeListing.PRESENT)), [draft.id]);
    assert.deepEqual(accepted(await driver.getOrigin({ session: one, server: 'Production', namespace: 'default', level: 4 })).approver, ben);
  });
});

describe('A page request', () => {
  it('is refused when its number or its size is not a whole number above zero', async () => {
    const driver = createDriver(configuration, seeded(), quiet);
    const session = await signIn(driver, 'ada');
    for (const bad of [
      { number: 0, size: 5 },
      { number: 1, size: 0 },
      { number: 1.5, size: 5 },
      { number: 1, size: -1 },
    ]) {
      refused(await driver.listChanges({ session, server: 'Staging', listing: ChangeListing.PRESENT, page: bad }), RefusalReason.OTHER);
      refused(await driver.listDrafts({ session, server: 'Staging', page: bad }), RefusalReason.OTHER);
      refused(await driver.listReleases({ session, server: 'Production', page: bad }), RefusalReason.OTHER);
    }
  });
});
