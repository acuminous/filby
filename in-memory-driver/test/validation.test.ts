import assert from 'node:assert/strict';
import { describe, it } from 'node:test';
import { Access } from '@filby/driver-interface';
import { createFixture } from '../src/fixture.js';
import type { Configuration, Seed } from '../src/index.js';
import { createDriver } from '../src/index.js';
import { configured, everyDraftAccess, everyReleaseAccess, everything, quiet, roles, seeded } from './support.js';

type Loose = Record<string, unknown>;

const valid = configured({ nobody: { Staging: [Access.READ_CHANGES] }, users: { ada: { Staging: everyDraftAccess, Production: everyReleaseAccess } } });

function configurationWith(change: (configuration: Configuration & Loose) => void): Configuration {
  const configuration = structuredClone(valid);
  change(configuration as Configuration & Loose);
  return configuration;
}

function seedWith(change: (seed: Required<Seed>) => void): Seed {
  const seed = seeded();
  change(seed);
  return seed;
}

const [vatRates, webhookHandler, parks, catalogue] = seeded().changes;
const [openingDates, summerOffers] = seeded().drafts;
const [release] = seeded().releases;
if (!vatRates || !webhookHandler || !parks || !catalogue || !openingDates || !summerOffers || !release) assert.fail('Expected the seed to hold four changes, two drafts and a release');

const badConfigurations: [string, Configuration, RegExp][] = [
  ['is not an object', 'servers' as unknown as Configuration, /configuration must be an object/],
  ['has no list of users', configurationWith((configuration) => Reflect.deleteProperty(configuration, 'users')), /users must be a list/],
  ['has no list of servers', configurationWith((configuration) => Reflect.deleteProperty(configuration, 'servers')), /servers must be a list/],
  ['has a blank name', configurationWith((configuration) => Object.assign(configuration, { name: ' ' })), /name must be a string that is not blank/],
  ['has a user with no user name', configurationWith((configuration) => configuration.users.push({ userName: '', name: 'Nobody', password: 'secret' })), /users\[3\]\.userName must be a string that is not blank/],
  ['has a user with no display name', configurationWith((configuration) => configuration.users.push({ userName: 'dee', password: 'secret' } as Configuration['users'][number])), /users\[3\]\.name must be a string that is not blank/],
  ['has a user with no password', configurationWith((configuration) => configuration.users.push({ userName: 'dee', name: 'Dee Example', password: '' })), /users\[3\]\.password must be a string that is not blank/],
  ['has two users with one user name', configurationWith((configuration) => configuration.users.push({ userName: 'ada', name: 'Another Ada', password: 'secret' })), /more than one user is named ada/],
  ['has a server with no name', configurationWith((configuration) => configuration.servers.push({ name: '' })), /servers\[2\]\.name must be a string that is not blank/],
  ['has two servers with one name', configurationWith((configuration) => configuration.servers.push({ name: 'Staging' })), /more than one server is named Staging/],
  ['has a server that names an unknown upstream', configurationWith((configuration) => configuration.servers.push({ name: 'Live', upstream: 'Preview' })), /the upstream of Live is Preview, which is not a server listed before it/],
  ['has a server listed before its upstream', configurationWith((configuration) => configuration.servers.reverse()), /the upstream of Production is Staging, which is not a server listed before it/],
  ['has a server that is its own upstream', configurationWith((configuration) => configuration.servers.push({ name: 'Live', upstream: 'Live' })), /the upstream of Live is Live, which is not a server listed before it/],
  ['holds a key that it does not know', configurationWith((configuration) => Object.assign(configuration, { acess: {} })), /the configuration holds acess, which is not one of name, users, servers, migrations, access/],
  ['has a user with a key that it does not know', configurationWith((configuration) => Object.assign(configuration.users[0] ?? {}, { pasword: 'secret' })), /users\[0\] holds pasword, which is not one of userName, name, password/],
  ['has a server with a key that it does not know', configurationWith((configuration) => Object.assign(configuration.servers[1] ?? {}, { from: 'Staging' })), /servers\[1\] holds from, which is not one of name, upstream, branch/],
  ['has access with a key that it does not know', configurationWith((configuration) => Object.assign(configuration.access ?? {}, { everybody: {} })), /access holds everybody, which is not one of nobody, users/],
  ['gives access to an unknown user', configurationWith((configuration) => Object.assign(configuration.access?.users ?? {}, { dee: {} })), /access\.users names dee, who is not a user/],
  ['gives a user access to an unknown server', configurationWith((configuration) => Object.assign(configuration.access?.users?.ada ?? {}, { Live: [] })), /access\.users\.ada names Live, which is not a server/],
  ['gives nobody access to an unknown server', configurationWith((configuration) => Object.assign(configuration.access?.nobody ?? {}, { Live: [] })), /access\.nobody names Live, which is not a server/],
  ['gives access that is not a list', configurationWith((configuration) => Object.assign(configuration.access?.users?.ada ?? {}, { Staging: Access.READ_CHANGES })), /access\.users\.ada\.Staging must be a list/],
  ['gives an access that does not exist', configurationWith((configuration) => Object.assign(configuration.access?.users?.ada ?? {}, { Staging: ['MERGE'] })), /access\.users\.ada\.Staging holds MERGE, which is not one of READ_CHANGES, /],
  ['gives an access twice', configurationWith((configuration) => Object.assign(configuration.access?.users?.ada ?? {}, { Staging: [Access.READ_CHANGES, Access.READ_CHANGES] })), /access\.users\.ada\.Staging holds READ_CHANGES more than once/],
  ['lets nobody act', configurationWith((configuration) => Object.assign(configuration.access?.nobody ?? {}, { Staging: [Access.READ_CHANGES, Access.PROPOSE_DRAFT] })), /access\.nobody\.Staging holds PROPOSE_DRAFT, and a visitor who has not signed in can only read/],
  ['gives release access on a server with no upstream', configurationWith((configuration) => Object.assign(configuration.access?.users?.ada ?? {}, { Staging: [Access.READ_CHANGES, Access.APPROVE_RELEASE] })), /access\.users\.ada\.Staging holds APPROVE_RELEASE, and Staging has no upstream to receive a release from/],
  ['gives draft access on a server with an upstream', configurationWith((configuration) => Object.assign(configuration.access?.users?.ada ?? {}, { Production: [Access.READ_DRAFTS] })), /access\.users\.ada\.Production holds READ_DRAFTS, and drafts belong to a server with no upstream/],
];

const badSeeds: [string, Seed, RegExp][] = [
  ['is not an object', [] as unknown as Seed, /seed must be an object/],
  ['has changes that are not a list', { changes: {} } as unknown as Seed, /changes must be a list/],
  ['holds a key that it does not know', { change: [] } as unknown as Seed, /the seed holds change, which is not one of changes, drafts, releases/],
  ['has a change with a key that it does not know', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { aprover: 'ben' })), /changes\[0\] holds aprover, which is not one of id, title, comment, author, migrations, changeTypes, packageVersion, link, approver, since, releasedBy/],
  ['has a migration with a key that it does not know', seedWith((seed) => Object.assign(seed.changes[0]?.migrations[0] ?? {}, { file: '0001.a.yaml' })), /changes\[0\]\.migrations\[0\] holds file, which is not one of namespace, level, name, link/],
  ['has a change whose release has a key that it does not know', seedWith((seed) => Object.assign(seed.changes[0]?.releasedBy?.Production ?? {}, { mergedAt: '2026-11-03T09:00:00.000Z' })), /changes\[0\]\.releasedBy\.Production holds mergedAt, which is not one of proposer, proposedAt, approver, approvedAt, merger/],
  ['has a draft with a key that it does not know', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { since: {} })), /drafts\[0\] holds since, which is not one of id, server, title, comment, author, migrations, changeTypes, packageVersion, link, preparedAt, proposer, proposedAt, approver, approvedAt/],
  ['has a release with a key that it does not know', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approver: 'ben' })), /releases\[0\] holds approver, which is not one of id, server, upTo, proposer, proposedAt, approvals, squashed, name, link/],
  ['has a release with an approval that has a key it does not know', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ben', approvedAt: '2026-12-07T09:00:00.000Z', by: 'ben' }] })), /releases\[0\]\.approvals\[0\] holds by, which is not one of approver, approvedAt/],
  ['has a squashed release with a key that it does not know', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { squashed: { merger: 'ben', mergedAt: '2026-12-08T09:00:00.000Z', approver: 'ben' } })), /releases\[0\]\.squashed holds approver, which is not one of merger, mergedAt/],
  ['has a draft that adds a migration a change adds', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { migrations: [{ namespace: 'default', level: 3, name: '0003.again.yaml' }] })), /drafts\[0\] adds the migration default 3, which changes\[3\] already adds/],
  ['has two drafts that add one migration', seedWith((seed) => Object.assign(seed.drafts[1] ?? {}, { migrations: [{ namespace: 'default', level: 4, name: '0004.again.yaml' }] })), /drafts\[1\] adds the migration default 4, which drafts\[0\] already adds/],
  ['has two changes with one identifier', seedWith((seed) => seed.changes.push({ ...catalogue, migrations: [] })), /more than one change or draft has the id catalogue/],
  ['has a draft with the identifier of a change', seedWith((seed) => seed.drafts.push({ ...openingDates, id: 'parks', migrations: [] })), /more than one change or draft has the id parks/],
  ['has two drafts with one identifier', seedWith((seed) => seed.drafts.push({ ...openingDates })), /more than one change or draft has the id opening-dates/],
  ['has a change with a blank package version', seedWith((seed) => seed.changes.push({ ...catalogue, id: 'another', migrations: [], packageVersion: ' ' })), /changes\[4\]\.packageVersion must be a string that is not blank/],
  ['has a draft with a package version that is not a string', seedWith((seed) => seed.drafts.push({ ...openingDates, id: 'another', migrations: [], packageVersion: 2 as unknown as string })), /drafts\[2\]\.packageVersion must be a string that is not blank/],
  ['has a change with no identifier', seedWith((seed) => seed.changes.push({ ...catalogue, id: '' })), /changes\[4\]\.id must be a string that is not blank/],
  ['has a change with no title', seedWith((seed) => Reflect.deleteProperty(seed.changes[0] ?? {}, 'title')), /changes\[0\]\.title must be a string/],
  ['has a change with no comment', seedWith((seed) => Reflect.deleteProperty(seed.changes[0] ?? {}, 'comment')), /changes\[0\]\.comment must be a string/],
  ['has a change without its change types', seedWith((seed) => Reflect.deleteProperty(seed.changes[0] ?? {}, 'changeTypes')), /changes\[0\]\.changeTypes must be a list/],
  ['has a change with a change type that is not known', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { changeTypes: ['MIGRATIONS', 'DOCUMENTS'] })), /changes\[0\]\.changeTypes holds DOCUMENTS, and a change type is MIGRATIONS, CODE or OTHER/],
  ['has a change with no change type', seedWith((seed) => Object.assign(seed.changes[1] ?? {}, { migrations: [], changeTypes: [] })), /changes\[1\]\.changeTypes must hold at least one change type/],
  ['has a change that names a change type twice', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { changeTypes: ['MIGRATIONS', 'MIGRATIONS'] })), /changes\[0\]\.changeTypes names a change type more than once/],
  ['has a change with migrations and without MIGRATIONS among its change types', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { changeTypes: ['CODE'] })), /changes\[0\]\.changeTypes must hold MIGRATIONS when changes\[0\]\.migrations lists any, and only then/],
  ['has a change by an unknown author', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { author: 'dee' })), /changes\[0\]\.author is dee, who is not a user/],
  ['has a change with an unknown approver', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { approver: 'dee' })), /changes\[0\]\.approver is dee, who is not a user/],
  ['has a change approved by its author', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { approver: 'ada' })), /changes\[0\]\.approver is ada, who authored it/],
  ['has a change with a link that is not a URL', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { link: '/changes/1' })), /changes\[0\]\.link must be an absolute URL/],
  ['has a change with migrations that are not a list', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { migrations: 'none' })), /changes\[0\]\.migrations must be a list/],
  ['has a migration with no namespace', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { migrations: [{ level: 1, name: '0001.a.yaml' }] })), /changes\[0\]\.migrations\[0\]\.namespace must be a string that is not blank/],
  ['has a migration whose level is not a whole number', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { migrations: [{ namespace: 'default', level: '0001', name: '0001.a.yaml' }] })), /changes\[0\]\.migrations\[0\]\.level must be a whole number/],
  ['has a migration with no name', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { migrations: [{ namespace: 'default', level: 1 }] })), /changes\[0\]\.migrations\[0\]\.name must be a string that is not blank/],
  ['has a migration with a link that is not a URL', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { migrations: [{ namespace: 'default', level: 1, name: '0001.a.yaml', link: 'a.yaml' }] })), /changes\[0\]\.migrations\[0\]\.link must be an absolute URL/],
  ['has two changes that add one migration', seedWith((seed) => Object.assign(seed.changes[1] ?? {}, { migrations: [{ namespace: 'default', level: 1, name: '0001.again.yaml' }], changeTypes: ['MIGRATIONS', 'CODE'] })), /changes\[1\] adds the migration default 1, which changes\[0\] already adds/],
  ['has a change that is on no server', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { since: {} })), /changes\[0\]\.since must give the date the change reached at least one server/],
  ['has a change on an unknown server', seedWith((seed) => Object.assign(seed.changes[0]?.since ?? {}, { Live: '2026-11-04T09:00:00.000Z' })), /changes\[0\]\.since names Live, which is not a server/],
  ['has a change with a date that is not a date', seedWith((seed) => Object.assign(seed.changes[0]?.since ?? {}, { Production: 'yesterday' })), /changes\[0\]\.since\.Production must be an ISO 8601 date and time/],
  ...['1', '-90', 'Dec 1 2026', '2026-11-01', '2026-11-01T09:00Z', '2026-11-01T09:00:00', '2026-11-01 09:00:00Z', '2026-02-30T09:00:00Z', '2026-11-01T24:00:00Z', '2026-11-01T09:00:00+0100'].map((written): [string, Seed, RegExp] => [`has a change dated ${written}, which is not an ISO 8601 date and time`, seedWith((seed) => Object.assign(seed.changes[0]?.since ?? {}, { Staging: written })), /changes\[0\]\.since\.Staging must be an ISO 8601 date and time/]),
  ['has a change on a server and not on its upstream', seedWith((seed) => Object.assign(seed.changes[3] ?? {}, { since: { Production: '2026-12-06T09:00:00.000Z' } })), /changes\[3\] is on Production and not on Staging, its upstream/],
  ['has a change on a later server that does not say who released it', seedWith((seed) => Reflect.deleteProperty(seed.changes[0] ?? {}, 'releasedBy')), /changes\[0\]\.releasedBy must name who proposed and who approved the release that carried the change to Production/],
  ['has a change released to a first server', seedWith((seed) => Object.assign(seed.changes[0]?.releasedBy ?? {}, { Staging: { proposer: 'ada', approver: 'ben' } })), /changes\[0\]\.releasedBy names Staging, which is not a server that the change reached by a release/],
  ['has a change released to a server it is not on', seedWith((seed) => Object.assign(seed.changes[2] ?? {}, { releasedBy: { Production: { proposer: 'ada', approver: 'ben' } } })), /changes\[2\]\.releasedBy names Production, which is not a server that the change reached by a release/],
  ['has a change whose release is not an object', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: 'ada' } })), /changes\[0\]\.releasedBy\.Production must be an object/],
  ['has a change released by an unknown proposer', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'dee', approver: 'ada' } } })), /changes\[0\]\.releasedBy\.Production\.proposer is dee, who is not a user/],
  ['has a change whose release has an unknown approver', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'ada' } } })), /changes\[0\]\.releasedBy\.Production\.approver is undefined, who is not a user/],
  ['has a change whose release was approved by its proposer', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'ada', approver: 'ada' } } })), /changes\[0\]\.releasedBy\.Production\.approver is ada, who proposed the release/],
  ['has a change whose release was merged by an unknown user', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'ben', approver: 'ada', merger: 'dee' } } })), /changes\[0\]\.releasedBy\.Production\.merger/],
  ['has a change whose release was approved after the change reached the server', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'ben', approver: 'ada', approvedAt: '2026-11-03T09:00:01.000Z' } } })), /changes\[0\]\.releasedBy\.Production\.approvedAt is after the change reached Production/],
  ['has a change whose release was proposed after it was approved', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'ben', approver: 'ada', proposedAt: '2026-11-03T09:00:01.000Z' } } })), /changes\[0\]\.releasedBy\.Production\.proposedAt is after the release was approved/],
  ['has a change whose release was proposed at no date', seedWith((seed) => Object.assign(seed.changes[0] ?? {}, { releasedBy: { Production: { proposer: 'ben', approver: 'ada', proposedAt: 'yesterday' } } })), /changes\[0\]\.releasedBy\.Production\.proposedAt must be an ISO 8601 date and time/],
  ['has changes that are not listed oldest first', seedWith((seed) => seed.changes.reverse()), /changes\[1\] reached Staging before changes\[0\], and changes are listed oldest first/],
  ['has a draft for an unknown server', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { server: 'Live' })), /drafts\[0\]\.server is Live, which is not a server/],
  ['has a draft for a server with an upstream', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { server: 'Production' })), /drafts\[0\]\.server is Production, and drafts belong to a server with no upstream/],
  ['has a draft by an unknown author', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { author: 'dee' })), /drafts\[0\]\.author is dee, who is not a user/],
  ['has a draft with no date', seedWith((seed) => Reflect.deleteProperty(seed.drafts[0] ?? {}, 'preparedAt')), /drafts\[0\]\.preparedAt must be an ISO 8601 date and time/],
  ['has a draft with a proposer and no date', seedWith((seed) => Reflect.deleteProperty(seed.drafts[1] ?? {}, 'proposedAt')), /drafts\[1\] must have both proposer and proposedAt, or neither/],
  ['has a draft with a date and no proposer', seedWith((seed) => Reflect.deleteProperty(seed.drafts[1] ?? {}, 'proposer')), /drafts\[1\] must have both proposer and proposedAt, or neither/],
  ['has a draft with an unknown proposer', seedWith((seed) => Object.assign(seed.drafts[1] ?? {}, { proposer: 'dee' })), /drafts\[1\]\.proposer is dee, who is not a user/],
  ['has a draft with a migration that is not an object', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { migrations: ['0004.a.yaml'] })), /drafts\[0\]\.migrations\[0\] must be an object/],
  ['has two releases with one identifier', seedWith((seed) => seed.releases.push({ ...release })), /more than one release has the id release-to-production/],
  ['has two proposed releases to one server', seedWith((seed) => seed.releases.push({ ...release, id: 'another' })), /releases\[1\] is a second open release to Production, and a server has one at a time/],
  ['has a draft with an approver and no date', seedWith((seed) => Object.assign(seed.drafts[1] ?? {}, { approver: 'cy' })), /drafts\[1\] must have both approver and approvedAt, or neither/],
  ['has a draft that is approved and not proposed', seedWith((seed) => Object.assign(seed.drafts[0] ?? {}, { approver: 'ben', approvedAt: '2026-12-13T09:00:00.000Z' })), /drafts\[0\] has an approver and no proposer, and a draft is proposed before it is approved/],
  ['has a draft approved by an unknown user', seedWith((seed) => Object.assign(seed.drafts[1] ?? {}, { approver: 'dee', approvedAt: '2026-12-13T09:00:00.000Z' })), /drafts\[1\]\.approver is dee, who is not a user/],
  ['has a draft approved by its author', seedWith((seed) => Object.assign(seed.drafts[1] ?? {}, { approver: 'ben', approvedAt: '2026-12-13T09:00:00.000Z' })), /drafts\[1\]\.approver is ben, who authored it/],
  ['has a draft approved before it was proposed', seedWith((seed) => Object.assign(seed.drafts[1] ?? {}, { approver: 'cy', approvedAt: '2026-12-11T10:00:00.000Z' })), /drafts\[1\]\.approvedAt is before the draft was proposed/],
  ['has a release whose approvals are not a list', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: 'ben' })), /releases\[0\]\.approvals must be a list/],
  ['has a release approved by an unknown user', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'dee', approvedAt: '2026-12-07T09:00:00.000Z' }] })), /releases\[0\]\.approvals\[0\]\.approver is dee, who is not a user/],
  ['has a release approved by its proposer', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ada', approvedAt: '2026-12-07T09:00:00.000Z' }] })), /releases\[0\]\.approvals\[0\]\.approver is ada, who proposed the release/],
  ['has a release approved twice by one user', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ben', approvedAt: '2026-12-07T09:00:00.000Z' }, { approver: 'ben', approvedAt: '2026-12-08T09:00:00.000Z' }] })), /releases\[0\]\.approvals\[1\]\.approver is ben, who has already approved the release/],
  ['has a release with an approval at no date', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ben' }] })), /releases\[0\]\.approvals\[0\]\.approvedAt must be an ISO 8601 date and time/],
  ['has a release approved before it was proposed', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ben', approvedAt: '2026-12-05T09:00:00.000Z' }] })), /releases\[0\]\.approvals\[0\]\.approvedAt is before the release was proposed/],
  ['has a release whose approvals are not in the order they were given', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ben', approvedAt: '2026-12-08T09:00:00.000Z' }, { approver: 'cy', approvedAt: '2026-12-07T09:00:00.000Z' }] })), /releases\[0\]\.approvals\[1\]\.approvedAt is before the approval listed before it/],
  ['has a release to an unknown server', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { server: 'Live' })), /releases\[0\]\.server is Live, which is not a server/],
  ['has a release to a server with no upstream', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { server: 'Staging' })), /releases\[0\]\.server is Staging, which has no upstream to receive a release from/],
  ['has a release by an unknown proposer', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { proposer: 'dee' })), /releases\[0\]\.proposer is dee, who is not a user/],
  ['has a release with no date', seedWith((seed) => Reflect.deleteProperty(seed.releases[0] ?? {}, 'proposedAt')), /releases\[0\]\.proposedAt must be an ISO 8601 date and time/],
  ['has a release up to an unknown change', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { upTo: 'nothing' })), /releases\[0\]\.upTo is nothing, which is not a change that is available to Production/],
  ['has a release with a blank name', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { name: ' ' })), /releases\[0\]\.name must be a string that is not blank/],
  ['has a squashed release that is not an object', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { squashed: true })), /releases\[0\]\.squashed must be an object/],
  ['has a release squashed by an unknown user', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { squashed: { merger: 'dee', mergedAt: '2026-12-08T09:00:00.000Z' } })), /releases\[0\]\.squashed\.merger is dee, who is not a user/],
  ['has a release squashed at no date', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { squashed: { merger: 'ben' } })), /releases\[0\]\.squashed\.mergedAt must be an ISO 8601 date and time/],
  ['has a release squashed before it was proposed', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { squashed: { merger: 'ben', mergedAt: '2026-12-05T09:00:00.000Z' } })), /releases\[0\]\.squashed\.mergedAt is before the release was proposed/],
  ['has a release squashed before it was approved', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { approvals: [{ approver: 'ben', approvedAt: '2026-12-08T09:00:00.000Z' }], squashed: { merger: 'ben', mergedAt: '2026-12-07T09:00:00.000Z' } })), /releases\[0\]\.squashed\.mergedAt is before the release was approved/],
  ['has a release up to a change the server already has', seedWith((seed) => Object.assign(seed.releases[0] ?? {}, { upTo: 'vat-rates' })), /releases\[0\]\.upTo is vat-rates, which is not a change that is available to Production/],
];

describe('Creating a driver is refused when the configuration', () => {
  for (const [name, configuration, expected] of badConfigurations) {
    it(name, () => {
      assert.throws(() => createDriver(configuration, {}, quiet), expected);
      assert.throws(() => createDriver(configuration, {}, quiet), /^Error: The configuration of the in-memory driver is not valid: /);
    });
  }
});

describe('Creating a driver is refused when the seed', () => {
  for (const [name, seed, expected] of badSeeds) {
    it(name, () => {
      assert.throws(() => createDriver(valid, seed, quiet), expected);
      assert.throws(() => createDriver(valid, seed, quiet), /^Error: The seed of the in-memory driver is not valid: /);
    });
  }
});

describe('Creating a driver', () => {
  it('accepts the configuration and the seed that the other tests use', () => {
    createDriver(valid, seeded(), quiet);
    createDriver(everything, undefined, quiet);
    createDriver({ users: [], servers: [] }, {}, quiet);
  });

  it('accepts a date and time in ISO 8601, with or without a fraction of a second, in UTC or at an offset', () => {
    for (const written of ['2026-11-01T09:00:00Z', '2026-11-01T09:00:00.000Z', '2026-11-01T09:00:00.123456Z', '2026-11-01T10:00:00+01:00', '2026-11-01T03:30:00.000-05:30']) {
      createDriver(valid, seedWith((seed) => Object.assign(seed.changes[0]?.since ?? {}, { Staging: written })), quiet);
    }
  });

  it('does not warn when it refuses a configuration', () => {
    const warnings: string[] = [];
    assert.throws(() => createDriver({ users: [], servers: [{ name: '' }] }, {}, { warn: (message) => warnings.push(message) }));
    assert.deepEqual(warnings, []);
  });
});

describe('Creating a fixture is refused when', () => {
  const bad: [string, Parameters<typeof createFixture>[1], RegExp][] = [
    ['a user is not in the configuration', { ...roles, users: { one: 'ada', two: 'dee' } }, /The fixture names dee, who is not a user/],
    ['both users are the same', { ...roles, users: { one: 'ada', two: 'ada' } }, /The fixture needs two different users/],
    ['a server is not in the configuration', { ...roles, servers: { first: 'Live', second: 'Production' } }, /The fixture names Live, which is not a server/],
    ['the first server has an upstream', { ...roles, servers: { first: 'Production', second: 'Production' } }, /The first server of the fixture must have no upstream/],
    ['the second server does not receive releases from the first', { users: roles.users, servers: { first: 'Staging', second: 'Other' } }, /The second server of the fixture must have the first as its upstream/],
  ];
  const configuration: Configuration = { ...everything, servers: [...everything.servers, { name: 'Other' }] };
  for (const [name, chosen, expected] of bad) {
    it(name, () => {
      assert.throws(() => createFixture(configuration, chosen, quiet), expected);
    });
  }
});
