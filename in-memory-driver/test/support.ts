import assert from 'node:assert/strict';
import type { Driver, Refusal, Result } from '@filby/driver-interface';
import { Access, SignInMethod, SignInStatus } from '@filby/driver-interface';
import type { Roles } from '../src/fixture.js';
import type { Configuration, Options, Seed } from '../src/index.js';

export const quiet: Options = { warn() {} };

export const everyDraftAccess: Access[] = [Access.READ_CHANGES, Access.READ_DRAFTS, Access.PROPOSE_DRAFT, Access.APPROVE_DRAFT, Access.WITHDRAW_DRAFT];
export const everyReleaseAccess: Access[] = [Access.READ_CHANGES, Access.PROPOSE_RELEASE, Access.APPROVE_RELEASE, Access.WITHDRAW_RELEASE];

export const roles: Roles = { users: { one: 'ada', two: 'ben' }, servers: { first: 'Staging', second: 'Production' } };

export function configured(access: Configuration['access'] = {}): Configuration {
  return {
    users: [
      { userName: 'ada', name: 'Ada Example', password: 'ada-secret' },
      { userName: 'ben', name: 'Ben Example', password: 'ben-secret' },
      { userName: 'cy', name: 'Cy Example', password: 'cy-secret' },
    ],
    servers: [{ name: 'Staging' }, { name: 'Production', upstream: 'Staging' }],
    access,
  };
}

export function forBoth(first: Access[], second: Access[], nobody?: { Staging?: Access[]; Production?: Access[] }): Configuration {
  const each = { Staging: first, Production: second };
  return configured({ ...(nobody ? { nobody } : {}), users: { ada: each, ben: each } });
}

export const everything = forBoth(everyDraftAccess, everyReleaseAccess);

export function seeded(): Required<Seed> {
  const migration = (level: number, name: string) => ({ namespace: 'default', level, name });
  return {
    changes: [
      { id: 'vat-rates', title: 'Initial VAT rates', comment: 'The rates from 2020', author: 'ada', approver: 'ben', migrations: [migration(1, '0001.initial-vat-rates.yaml')], changesOtherThanMigrations: false, packageVersion: '1.4.0', link: 'https://changes.example.com/1', since: { Staging: '2026-11-01T09:00:00.000Z', Production: '2026-11-03T09:00:00.000Z' }, releasedBy: { Production: { proposer: 'ben', approver: 'ada' } } },
      { id: 'webhook-handler', title: 'Handle park webhooks', comment: 'Code only', author: 'ben', migrations: [], changesOtherThanMigrations: true, packageVersion: '1.4.1', since: { Staging: '2026-11-10T09:00:00.000Z', Production: '2026-11-12T09:00:00.000Z' }, releasedBy: { Production: { proposer: 'ada', approver: 'ben' } } },
      { id: 'parks', title: 'Parks', comment: 'The parks open in 2026', author: 'ada', approver: 'ben', migrations: [migration(2, '0002.parks.yaml'), { namespace: 'prices', level: 1, name: '0001.prices.yaml', link: 'https://changes.example.com/3/prices' }], changesOtherThanMigrations: false, packageVersion: '1.4.1', since: { Staging: '2026-12-01T09:00:00.000Z' } },
      { id: 'catalogue', title: 'Catalogue 2027', comment: 'Next year', author: 'ben', migrations: [migration(3, '0003.catalogue-2027.yaml')], changesOtherThanMigrations: true, packageVersion: '1.5.0', since: { Staging: '2026-12-05T09:00:00.000Z' } },
    ],
    drafts: [
      { id: 'opening-dates', server: 'Staging', title: 'Park opening dates', comment: 'Dates for 2027', author: 'ada', migrations: [migration(4, '0004.park-opening-dates.yaml')], changesOtherThanMigrations: false, packageVersion: '1.5.1', preparedAt: '2026-12-10T09:00:00.000Z' },
      { id: 'summer-offers', server: 'Staging', title: 'Summer offers', comment: 'Offers for 2027', author: 'ben', migrations: [migration(5, '0005.summer-offers.yaml')], changesOtherThanMigrations: false, packageVersion: '1.6.0', link: 'https://changes.example.com/drafts/5', preparedAt: '2026-12-11T09:00:00.000Z', proposer: 'ada', proposedAt: '2026-12-12T09:00:00.000Z' },
    ],
    releases: [{ id: 'release-to-production', server: 'Production', upTo: 'parks', proposer: 'ada', proposedAt: '2026-12-06T09:00:00.000Z', link: 'https://changes.example.com/releases/1' }],
  };
}

export function unversioned(): Required<Seed> {
  const { changes, drafts, releases } = seeded();
  return { changes: changes.map(({ packageVersion, ...change }) => change), drafts: drafts.map(({ packageVersion, ...draft }) => draft), releases };
}

export async function signIn(driver: Driver, userName: string): Promise<string> {
  const step = accepted(await driver.signIn({ method: SignInMethod.PASSWORD, userName, password: `${userName}-secret` }));
  if (step.status !== SignInStatus.SIGNED_IN) assert.fail(`Expected ${userName} to be signed in`);
  return step.session;
}

export function accepted<Value>(result: Result<Value>): Value {
  if (!result.ok) assert.fail(`Expected an answer but was refused with ${result.refusal.reason}: ${result.refusal.message}`);
  return result.value;
}

export function refused<Value>(result: Result<Value>, reason: Refusal['reason']): Refusal {
  if (result.ok) assert.fail(`Expected a refusal with ${reason} but was given an answer`);
  assert.equal(result.refusal.reason, reason);
  assert.notEqual(result.refusal.message, '');
  return result.refusal;
}

export const page = { number: 1, size: 10 };

export function ids(items: { id: string }[]): string[] {
  return items.map((item) => item.id);
}
