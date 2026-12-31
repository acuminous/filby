import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import type { Draft, DraftFile, DraftMigration, Driver } from '@filby/driver-interface';
import { Access, ChangeType, DraftCurrency, DraftState, RefusalReason, TouchOperation } from '@filby/driver-interface';
import { getTouchedEntities } from '@filby/framework';
import type { Configuration, Seed } from '../src/index.js';
import { createControlledDriver, createDriver } from '../src/index.js';
import { accepted, configured, everyDraftAccess, everyReleaseAccess, everything, forBoth, quiet, refused, seeded, signIn } from './support.js';

const yaml = `- operation: ADD_CHANGE_SET
  description: Park prices
  effective: 2027-03-01
  timezone: Europe/London
  changes:
    - entity: Price@1
      source: ./park-prices.price.csv
    - entity: Old Price@1
      source: ./old-park-prices.price.csv
`;

const prices: DraftFile = { name: 'park-prices.price.csv', content: 'fby_action,id,amount\nSET,1,10.00\n' };
const oldPrices: DraftFile = { name: 'old-park-prices.price.csv', content: 'fby_action,id\nDELETE,1\n' };

function request(extra: Partial<{ title: string; folder: string; migrations: DraftMigration[]; proposed: boolean }> = {}) {
  return { server: 'Staging', title: 'Park prices', comment: 'Prices for 2027', folder: 'migrations', migrations: [{ migration: { name: 'park-prices.yaml', content: yaml }, files: [prices, oldPrices] }], proposed: false, ...extra };
}

function sourced(description: string, effective: string, source: string) {
  return `- operation: ADD_CHANGE_SET\n  description: ${description}\n  effective: ${effective}\n  timezone: Europe/London\n  changes:\n    - entity: Price@1\n      source: ./${source}\n`;
}

function expiring(slug: string): { migrations: [DraftMigration, DraftMigration] } {
  const [starts, expires] = [`${slug}.price.csv`, `${slug}-expiry.price.csv`];
  return {
    migrations: [
      { migration: { name: `${slug}.yaml`, content: sourced('Offer', '2027-03-01', starts) }, files: [{ name: starts, content: 'fby_action,id,amount\nSET,1,8.00\n' }] },
      { migration: { name: `${slug}-expiry.yaml`, content: sourced('Offer expiry', '2027-04-01', expires) }, files: [{ name: expires, content: 'fby_action,id,amount\nSET,1,10.00\n' }] },
    ],
  };
}

function changeSets(...sets: [entity: string, effective: string][]) {
  return JSON.stringify(sets.map(([entity, effective]) => ({ operation: 'ADD_CHANGE_SET', description: entity, effective, frames: [{ entity, version: 1, action: 'SET', data: [{ id: 1 }] }] })));
}

function arriving(level: number, name: string, content?: string) {
  return { author: 'ben', title: name, comment: '', migrations: [{ namespace: 'default', level, name, ...(content !== undefined && { content }) }], changeTypes: [ChangeType.MIGRATIONS], packageVersion: '2.0.0' };
}

function create(driver: Driver, session: string, extra?: Parameters<typeof request>[0]) {
  if (!driver.createDraft) assert.fail('Expected the in-memory driver to create drafts');
  return driver.createDraft({ session, ...request(extra) });
}

function update(driver: Driver, session: string, draft: string) {
  if (!driver.updateDraft) assert.fail('Expected the in-memory driver to update drafts');
  return driver.updateDraft({ session, server: 'Staging', draft });
}

function undeployed(driver: Driver, server = 'Staging', session?: string) {
  if (!driver.listUndeployed) assert.fail('Expected the in-memory driver to list undeployed migrations');
  return driver.listUndeployed({ ...(session !== undefined && { session }), server, deployed: [] });
}

async function started(configuration: Configuration = everything, seed: Seed = {}) {
  const { driver, controller } = createControlledDriver(configuration, seed, quiet);
  const ada = await signIn(driver, 'ada');
  const ben = await signIn(driver, 'ben');
  const staging = () => controller.state().servers.find((server) => server.name === 'Staging') ?? assert.fail('Expected a server named Staging');
  const read = async (draft: string) => accepted(await driver.getDraft({ session: ada, server: 'Staging', draft }));
  return { driver, controller, ada, ben, staging, read };
}

describe('A draft that the in-memory driver creates', () => {
  it('holds its migration and its files in the migrations folder, each named after its number', async () => {
    const { driver, controller, ada, staging } = await started();
    controller.changeArrives('Staging', arriving(13, '0013.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    const draft = accepted(await create(driver, ada));
    assert.deepEqual(draft.migrations, [{ namespace: 'default', level: 14, name: '0014.park-prices.yaml' }]);
    const [{ files = {} } = {} as { files?: Record<string, string> }] = staging().drafts;
    assert.deepEqual(Object.keys(files), ['migrations/0014.park-prices.yaml', 'migrations/0014.park-prices.price.csv', 'migrations/0014.old-park-prices.price.csv']);
    assert.equal(files['migrations/0014.park-prices.yaml'], yaml.replace('./park-prices.price.csv', './0014.park-prices.price.csv').replace('./old-park-prices.price.csv', './0014.old-park-prices.price.csv'));
    assert.equal(files['migrations/0014.park-prices.price.csv'], prices.content);
    assert.equal(files['migrations/0014.old-park-prices.price.csv'], oldPrices.content);
  });

  it('is written so that Filby reads the same change set from it before and after an update', async () => {
    const { driver, controller, ada, staging } = await started();
    const draft = accepted(await create(driver, ada));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    const before = staging().drafts[0]?.files ?? {};
    accepted(await update(driver, ada, draft.id));
    const after = staging().drafts[0]?.files ?? {};
    assert.deepEqual(Object.keys(after), ['migrations/0002.park-prices.yaml', 'migrations/0002.park-prices.price.csv', 'migrations/0002.old-park-prices.price.csv']);
    assert.match(after['migrations/0002.park-prices.yaml'] as string, /source: \.\/0002\.park-prices\.price\.csv\n/);
    assert.match(after['migrations/0002.park-prices.yaml'] as string, /source: \.\/0002\.old-park-prices\.price\.csv\n/);
    assert.doesNotMatch(after['migrations/0002.park-prices.yaml'] as string, /0001/);
    assert.deepEqual(getTouchedEntities('0002.park-prices.yaml', after['migrations/0002.park-prices.yaml'] as string), getTouchedEntities('0001.park-prices.yaml', before['migrations/0001.park-prices.yaml'] as string));
    assert.equal(after['migrations/0002.park-prices.price.csv'], prices.content);
  });

  it('keeps its files when it becomes a change', async () => {
    const { driver, ada, ben, staging } = await started();
    const draft = accepted(await create(driver, ada, { proposed: true }));
    accepted(await driver.approveDraft({ session: ben, server: 'Staging', draft: draft.id }));
    accepted(await driver.mergeDraft({ session: ada, server: 'Staging', draft: draft.id }));
    assert.deepEqual(Object.keys(staging().changes[0]?.files ?? {}), ['migrations/0001.park-prices.yaml', 'migrations/0001.park-prices.price.csv', 'migrations/0001.old-park-prices.price.csv']);
    const [migration] = accepted(await undeployed(driver, 'Staging', ada));
    assert.deepEqual(migration?.touched, {
      known: true,
      operations: [
        {
          operation: TouchOperation.ADD_CHANGE_SET,
          description: 'Park prices',
          effective: '2027-03-01T00:00:00.000Z',
          entities: [
            { name: 'Price', version: 1 },
            { name: 'Old Price', version: 1 },
          ],
        },
      ],
    });
  });

  it('holds each of two migrations under its own number, with the files it names', async () => {
    const { driver, controller, ada, staging } = await started();
    controller.changeArrives('Staging', arriving(13, '0013.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    const given = expiring('offer');
    const draft = accepted(await create(driver, ada, given));
    assert.deepEqual(draft.migrations, [
      { namespace: 'default', level: 14, name: '0014.offer.yaml' },
      { namespace: 'default', level: 15, name: '0015.offer-expiry.yaml' },
    ]);
    assert.deepEqual(staging().drafts[0]?.files, {
      'migrations/0014.offer.yaml': sourced('Offer', '2027-03-01', '0014.offer.price.csv'),
      'migrations/0015.offer-expiry.yaml': sourced('Offer expiry', '2027-04-01', '0015.offer-expiry.price.csv'),
      'migrations/0014.offer.price.csv': given.migrations[0].files[0]?.content,
      'migrations/0015.offer-expiry.price.csv': given.migrations[1].files[0]?.content,
    });
  });

  it('gives both of its migrations and their files the next numbers when it is updated, and both become one change', async () => {
    const { driver, controller, ada, ben, staging } = await started();
    const draft = accepted(await create(driver, ada, { ...expiring('offer'), proposed: true }));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    const updated = accepted(await update(driver, ada, draft.id));
    assert.deepEqual(updated.migrations, [
      { namespace: 'default', level: 2, name: '0002.offer.yaml' },
      { namespace: 'default', level: 3, name: '0003.offer-expiry.yaml' },
    ]);
    const expected = ['migrations/0002.offer.yaml', 'migrations/0003.offer-expiry.yaml', 'migrations/0002.offer.price.csv', 'migrations/0003.offer-expiry.price.csv'];
    assert.deepEqual(Object.keys(staging().drafts[0]?.files ?? {}), expected);
    assert.match(staging().drafts[0]?.files?.['migrations/0003.offer-expiry.yaml'] as string, /source: \.\/0003\.offer-expiry\.price\.csv\n/);
    accepted(await driver.approveDraft({ session: ben, server: 'Staging', draft: draft.id }));
    accepted(await driver.mergeDraft({ session: ada, server: 'Staging', draft: draft.id }));
    assert.deepEqual(Object.keys(staging().changes[0]?.files ?? {}), expected);
    assert.deepEqual(
      accepted(await undeployed(driver, 'Staging', ada)).map(({ level, touched }) => [level, touched.known && touched.operations.map((each) => 'description' in each && each.description)]),
      [
        [2, ['Offer']],
        [3, ['Offer expiry']],
        [1, ['Season']],
      ],
    );
  });

  it('has the package version of the newest change on the branch', async () => {
    const { driver, controller, ada, staging } = await started();
    accepted(await create(driver, ada, { migrations: [{ migration: { name: 'first.yaml', content: changeSets(['Price', '2027-03-01T00:00:00Z']) }, files: [] }] }));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    accepted(await create(driver, ada, { migrations: [{ migration: { name: 'second.yaml', content: changeSets(['Price', '2027-03-01T00:00:00Z']) }, files: [] }] }));
    assert.deepEqual(
      staging().drafts.map(({ title, packageVersion, currency }) => ({ title, packageVersion, currency })),
      [
        { title: 'Park prices', packageVersion: '2.0.0', currency: DraftCurrency.CURRENT },
        { title: 'Park prices', packageVersion: '0.0.0', currency: DraftCurrency.BEHIND },
      ],
    );
  });

  it('goes to the folder the caller names, in the namespace the configuration gives that folder', async () => {
    const configuration = { ...everything, migrations: [{ folder: 'migrations' }, { folder: 'prices/migrations', namespace: 'prices' }] };
    const { driver, controller, ada, staging } = await started(configuration);
    controller.changeArrives('Staging', arriving(7, '0007.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    const draft = accepted(await create(driver, ada, { folder: 'prices/migrations' }));
    assert.deepEqual(draft.migrations, [{ namespace: 'prices', level: 1, name: '0001.park-prices.yaml' }]);
    assert.equal(draft.currency, DraftCurrency.CURRENT);
    assert.ok(Object.keys(staging().drafts[0]?.files ?? {}).every((path) => path.startsWith('prices/migrations/0001.')));
    refused(await create(driver, ada, { folder: 'prices' }), RefusalReason.OTHER);
  });

  it('is refused with the reason when Filby cannot read its migration', async () => {
    const { driver, ada } = await started();
    assert.match(refused(await create(driver, ada, { migrations: [{ migration: { name: 'park-prices.yaml', content: '- operation: ADD_CHANGE_SET\n' }, files: [] }] }), RefusalReason.OTHER).message, /^The migration cannot be read: 0001\.park-prices\.yaml: /);
    assert.equal(refused(await create(driver, ada, { migrations: [{ migration: { name: 'park-prices.sql', content: 'SELECT 1;' }, files: [] }] }), RefusalReason.OTHER).message, 'Filby cannot tell what park-prices.sql touches');
    assert.equal(refused(await create(driver, ada, { migrations: [{ migration: { name: 'park-prices.yaml', content: JSON.stringify([{ operation: 'DROP_ENTITY', name: 'Price', version: 1 }]) }, files: [] }] }), RefusalReason.OTHER).message, 'park-prices.yaml holds no change set');
    assert.equal(refused(await create(driver, ada, { migrations: [{ migration: { name: '../park-prices.yaml', content: yaml }, files: [prices, oldPrices] }] }), RefusalReason.OTHER).message, "The file name '../park-prices.yaml' is not the name of a file in migrations");
    assert.equal(refused(await create(driver, ada, { folder: 'elsewhere' }), RefusalReason.OTHER).message, 'elsewhere is not a migrations folder of In-Memory Stub');
    assert.equal(refused(await create(driver, ada, { migrations: [{ migration: { name: 'park-prices.yaml', content: yaml }, files: [prices, oldPrices, { name: 'park.csv', content: '' }] }] }), RefusalReason.OTHER).message, 'park-prices.yaml does not name the file park.csv');
    assert.equal(refused(await create(driver, ada, { title: ' ' }), RefusalReason.OTHER).message, 'A draft needs a title');
    assert.equal(refused(await create(driver, ada, { migrations: [] }), RefusalReason.OTHER).message, 'A draft needs a list of at least one migration, each with its files, and a name and content for each');
  });

  it('is refused whole, naming the migration at fault, when one of its two migrations cannot be kept', async () => {
    const { driver, ada, staging } = await started();
    const [starts, expires] = expiring('offer').migrations;
    const refusal = async (second: DraftMigration) => refused(await create(driver, ada, { migrations: [starts, second] }), RefusalReason.OTHER).message;
    assert.match(await refusal({ migration: { ...expires.migration, content: '- operation: ADD_CHANGE_SET\n' }, files: [] }), /^The migration cannot be read: 0002\.offer-expiry\.yaml: /);
    assert.equal(await refusal({ migration: { ...expires.migration, content: JSON.stringify([{ operation: 'DROP_ENTITY', name: 'Price', version: 1 }]) }, files: [] }), 'offer-expiry.yaml holds no change set');
    assert.equal(await refusal({ ...expires, migration: { ...expires.migration, name: starts.migration.name } }), 'More than one file is named offer.yaml');
    assert.equal(await refusal({ migration: { ...expires.migration, content: starts.migration.content }, files: starts.files }), 'More than one file is named offer.price.csv');
    assert.equal(await refusal({ ...expires, files: [...expires.files, ...starts.files.map((file) => ({ ...file, name: 'offer.park.csv' }))] }), 'offer-expiry.yaml does not name the file offer.park.csv');
    assert.equal(refused(await create(driver, ada, { migrations: [{ ...starts, files: [...starts.files, ...expires.files] }, { ...expires, files: [] }] }), RefusalReason.OTHER).message, 'offer.yaml does not name the file offer-expiry.price.csv');
    assert.equal(refused(await create(driver, ada, { migrations: [{ migration: starts.migration }] as never }), RefusalReason.OTHER).message, 'A draft needs a list of at least one migration, each with its files, and a name and content for each');
    assert.deepEqual(staging().drafts, []);
  });
});

describe('Creating and updating a draft in the in-memory driver', () => {
  const without = (...members: Access[]) =>
    forBoth(
      everyDraftAccess.filter((member) => !members.includes(member)),
      everyReleaseAccess,
    );

  it('needs CREATE_DRAFT, and PROPOSE_DRAFT as well when the draft is created as proposed', async () => {
    const reader = await started(without(Access.CREATE_DRAFT));
    refused(await create(reader.driver, reader.ada), RefusalReason.NOT_PERMITTED);
    const author = await started(without(Access.PROPOSE_DRAFT));
    refused(await create(author.driver, author.ada, { proposed: true }), RefusalReason.NOT_PERMITTED);
    assert.deepEqual(author.staging().drafts, []);
    assert.equal(accepted(await create(author.driver, author.ada)).state, DraftState.DRAFT);
  });

  it('needs UPDATE_DRAFT to update', async () => {
    const { driver, controller, ada, read } = await started(without(Access.UPDATE_DRAFT));
    const draft = accepted(await create(driver, ada));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    refused(await update(driver, ada, draft.id), RefusalReason.NOT_PERMITTED);
    assert.equal((await read(draft.id)).currency, DraftCurrency.BEHIND);
  });

  it('is refused on a server that receives its changes in releases', async () => {
    const { driver, ada } = await started();
    refused(await create(driver, ada, { server: 'Production' } as never), RefusalReason.NOT_PERMITTED);
  });

  it('lets a migration arrive with the number a draft has taken', async () => {
    const { driver, controller, ada, read } = await started();
    const draft = accepted(await create(driver, ada));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    const waiting: Draft = await read(draft.id);
    assert.equal(waiting.currency, DraftCurrency.BEHIND);
    assert.equal(waiting.migrations[0]?.level, 1);
  });

  it('keeps an approval through an update, and hints that the draft may be merged only once it is current', async () => {
    const { driver, controller, ada, ben, read } = await started();
    const draft = accepted(await create(driver, ada, { proposed: true }));
    accepted(await driver.approveDraft({ session: ben, server: 'Staging', draft: draft.id }));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    assert.equal((await read(draft.id)).hints?.mayMerge, false);
    assert.match(refused(await driver.mergeDraft({ session: ada, server: 'Staging', draft: draft.id }), RefusalReason.WRONG_STATE).message, /is behind Staging, and must be updated first/);
    const updated = accepted(await update(driver, ben, draft.id));
    assert.equal(updated.state, DraftState.APPROVED);
    assert.equal(updated.approver?.id, 'ben');
    assert.equal((await read(draft.id)).hints?.mayMerge, true);
    assert.deepEqual(accepted(await driver.mergeDraft({ session: ada, server: 'Staging', draft: draft.id })).migrations, [{ namespace: 'default', level: 2, name: '0002.park-prices.yaml' }]);
  });

  it('does not count an overtaken draft as waiting for anyone, whatever its state', async () => {
    for (const state of [DraftState.DRAFT, DraftState.PROPOSED, DraftState.APPROVED]) {
      const { driver, controller, ada, ben, read } = await started();
      const draft = accepted(await create(driver, ada, { proposed: state !== DraftState.DRAFT }));
      if (state === DraftState.APPROVED) accepted(await driver.approveDraft({ session: ben, server: 'Staging', draft: draft.id }));
      const before = [accepted(await driver.waiting({ session: ada, server: 'Staging' })), accepted(await driver.waiting({ session: ben, server: 'Staging' }))];
      assert.deepEqual(before, { [DraftState.DRAFT]: [{ toPropose: true, toApprove: false, toMerge: false }, { toPropose: true, toApprove: false, toMerge: false }], [DraftState.PROPOSED]: [{ toPropose: false, toApprove: false, toMerge: false }, { toPropose: false, toApprove: true, toMerge: false }], [DraftState.APPROVED]: [{ toPropose: false, toApprove: false, toMerge: true }, { toPropose: false, toApprove: false, toMerge: true }] }[state]);
      controller.changeArrives('Staging', arriving(1, '0001.prices.yaml', changeSets(['Price', '2027-01-01T00:00:00Z'])));
      assert.equal((await read(draft.id)).currency, DraftCurrency.OVERTAKEN);
      for (const session of [ada, ben]) assert.deepEqual(accepted(await driver.waiting({ session, server: 'Staging' })), { toPropose: false, toApprove: false, toMerge: false }, `an overtaken draft that is ${state}`);
    }
  });

  it('counts a draft that is behind as waiting to be proposed or approved, and as waiting to be merged only once it is updated', async () => {
    const { driver, controller, ada, ben, read } = await started();
    const waiting = async (session: string) => accepted(await driver.waiting({ session, server: 'Staging' }));
    const draft = accepted(await create(driver, ada));
    controller.changeArrives('Staging', arriving(1, '0001.seasons.yaml', changeSets(['Season', '2027-01-01T00:00:00Z'])));
    assert.equal((await read(draft.id)).currency, DraftCurrency.BEHIND);
    assert.deepEqual(await waiting(ada), { toPropose: true, toApprove: false, toMerge: false });
    accepted(await driver.proposeDraft({ session: ada, server: 'Staging', draft: draft.id }));
    assert.deepEqual(await waiting(ben), { toPropose: false, toApprove: true, toMerge: false });
    accepted(await driver.approveDraft({ session: ben, server: 'Staging', draft: draft.id }));
    for (const session of [ada, ben]) assert.deepEqual(await waiting(session), { toPropose: false, toApprove: false, toMerge: accepted(await driver.getDraft({ session, server: 'Staging', draft: draft.id })).hints?.mayMerge });
    assert.equal((await waiting(ada)).toMerge, false);
    accepted(await update(driver, ada, draft.id));
    for (const session of [ada, ben]) assert.equal((await waiting(session)).toMerge, true);
  });

  it('counts a change set that takes effect between the two migrations of a draft, when they share an entity', async () => {
    const { driver, controller, ada, read } = await started();
    const draft = accepted(await create(driver, ada, expiring('offer')));
    controller.changeArrives('Staging', arriving(1, '0001.prices.yaml', changeSets(['Price', '2027-05-01T00:00:00Z'])));
    assert.equal((await read(draft.id)).currency, DraftCurrency.BEHIND);
    controller.changeArrives('Staging', arriving(2, '0002.prices.yaml', changeSets(['Price', '2027-03-15T00:00:00Z'])));
    assert.equal((await read(draft.id)).currency, DraftCurrency.OVERTAKEN);
  });

  it('counts a change set that takes effect between the two change sets of a draft, when they share an entity', async () => {
    const { driver, controller, ada, read } = await started();
    const content = changeSets(['Price', '2027-03-01T00:00:00Z'], ['Price', '2027-09-01T00:00:00Z'], ['Park', '2027-03-01T00:00:00Z']);
    const draft = accepted(await create(driver, ada, { migrations: [{ migration: { name: 'summer-prices.yaml', content }, files: [] }] }));
    controller.changeArrives('Staging', arriving(1, '0001.parks.yaml', changeSets(['Park', '2027-06-01T00:00:00Z'])));
    assert.equal((await read(draft.id)).currency, DraftCurrency.BEHIND);
    controller.changeArrives('Staging', arriving(2, '0002.prices.yaml', changeSets(['Price', '2027-06-01T00:00:00Z'])));
    assert.equal((await read(draft.id)).currency, DraftCurrency.OVERTAKEN);
  });
});

describe('The migrations that the in-memory driver lists as not deployed', () => {
  it('are read for what they touch when the seed or the arrival gives their content, and are unknown otherwise', async () => {
    const seed = seeded();
    const [vat, ...others] = seed.changes;
    const read = { ...vat, migrations: [{ namespace: 'default', level: 1, name: '0001.initial-vat-rates.yaml', content: changeSets(['VAT Rate', '2020-01-01T00:00:00Z']) }] } as (typeof seed.changes)[number];
    const driver = createDriver(forBoth(everyDraftAccess, everyReleaseAccess, { Staging: [Access.READ_CHANGES], Production: [Access.READ_CHANGES] }), { ...seed, changes: [read, ...others] }, quiet);
    const listed = accepted(await undeployed(driver));
    assert.deepEqual(
      listed.map(({ namespace, level, touched }) => ({ namespace, level, known: touched.known })),
      [
        { namespace: 'default', level: 3, known: false },
        { namespace: 'default', level: 2, known: false },
        { namespace: 'prices', level: 1, known: false },
        { namespace: 'default', level: 1, known: true },
      ],
    );
    assert.deepEqual(
      accepted(await undeployed(driver, 'Production')).map(({ level }) => level),
      [1],
    );
    if (!driver.listUndeployed) assert.fail('Expected the in-memory driver to list undeployed migrations');
    refused(await driver.listUndeployed({ server: 'Staging', deployed: [{ namespace: 'default' }] as never }), RefusalReason.OTHER);
  });
});

describe('The migrations folders of the in-memory driver', () => {
  const invalid: [string, unknown, RegExp][] = [
    ['are not a list', 'migrations', /migrations must be a list/],
    ['are an empty list', [], /migrations must list at least one folder/],
    ['have an entry with no folder', [{ namespace: 'default' }], /migrations\[0\].folder must be a string that is not blank/],
    ['have an entry with a key that it does not know', [{ folder: 'migrations', path: 'x' }], /migrations\[0\] holds path, which is not one of folder, namespace/],
    ['name a folder twice', [{ folder: 'migrations' }, { folder: 'migrations', namespace: 'prices' }], /more than one migrations folder is named migrations/],
    ['give two folders one namespace', [{ folder: 'migrations' }, { folder: 'prices' }], /more than one migrations folder has the namespace default/],
  ];

  for (const [name, migrations, message] of invalid) {
    it(`are refused when they ${name}`, () => {
      assert.throws(() => createDriver({ ...configured(), migrations } as Configuration, {}, quiet), message);
    });
  }
});
