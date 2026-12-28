import type { Change } from '@filby/driver-interface';
import { describe, expect, it } from 'vitest';

import { type Applied, type Packages, standingOf, summarise } from '../src/releases';

const ADA = { id: 'ada', name: 'Ada Okafor' };
const MERGED = '2026-12-09T14:05:00.000Z';

function migration(level: number, namespace = 'default') {
  return { namespace, level, name: `${String(level).padStart(4, '0')}.change.yaml` };
}

function change(migrations: ReturnType<typeof migration>[], code = false, overrides: Partial<Change> = {}): Change {
  return { id: `change-${migrations.map(({ level }) => level).join('-') || 'code'}`, title: 'A change', comment: '', migrations, changeTypes: [...(migrations.length > 0 ? ['MIGRATIONS' as const] : []), ...(code ? ['CODE' as const] : [])], author: ADA, since: MERGED, ...overrides };
}

function applied(level: number, at = '2026-12-10T08:00:00.000Z', namespace = 'default'): Applied {
  return { namespace, level, applied: at };
}

function statuses(changes: Change[], reported: Applied[] | undefined) {
  return summarise(changes, reported).rows.map(({ status, at }) => [status, at]);
}

const BEN = { id: 'ben', name: 'Ben Hughes' };

function packages(running: string | undefined, versions: Record<string, string | null>): Packages {
  return { running, versions: new Map(Object.entries(versions)) };
}

function code(id: string, overrides: Partial<Change> = {}) {
  return change([], true, { id, ...overrides });
}

function release(approvedAt: string, proposer = BEN, approver = ADA) {
  return { release: { proposer, proposedAt: approvedAt, approvals: [{ approver, approvedAt }], merger: approver } };
}

function shown(changes: Change[], reported: Applied[] | undefined, ended = true) {
  return summarise(changes, reported, ended).rows.map(({ change: { id } }) => id);
}

function more(changes: Change[], reported: Applied[] | undefined) {
  return summarise(changes, reported, false).more;
}

describe('whether there is more to read', () => {
  const FIRST = release('2026-12-10T09:00:00.000Z');
  const SECOND = release('2026-12-11T09:00:00.000Z');

  it('is so until the reading holds a change whose migrations the server has all applied', () => {
    expect(more([change([migration(18)]), change([], true), change([migration(16), migration(17)])], [applied(16)])).toBe(true);
    expect(more([change([migration(18)]), change([migration(17)])], [applied(17)])).toBe(false);
  });

  it('is so until the reading holds a change from outside the release that carried that change', () => {
    const carried = [change([migration(18)], false, SECOND), change([], true, SECOND)];
    expect(more(carried, [applied(18)])).toBe(true);
    expect(more([...carried, change([migration(17)], false, FIRST)], [applied(18)])).toBe(false);
    expect(more([...carried, change([migration(17)])], [applied(18)])).toBe(false);
  });

  it('tells releases apart by who proposed them, who approved them and when', () => {
    const at = '2026-12-11T09:00:00.000Z';
    const top = change([migration(18)], false, release(at));
    expect(more([top, change([migration(17)], false, release(at))], [applied(18)])).toBe(true);
    expect(more([top, change([migration(17)], false, release(at, ADA, BEN))], [applied(18)])).toBe(false);
    expect(more([top, change([migration(17)], false, release(at, BEN, BEN))], [applied(18)])).toBe(false);
    expect(more([top, change([migration(17)], false, release('2026-12-11T09:00:01.000Z'))], [applied(18)])).toBe(false);
  });

  it('is always so when the server did not say what it has applied, has applied nothing, or the branch adds no migrations', () => {
    expect(more([change([migration(2)]), change([migration(1)])], undefined)).toBe(true);
    expect(more([change([migration(2)]), change([migration(1)])], [])).toBe(true);
    expect(more([change([], true)], [applied(1)])).toBe(true);
  });

  it('is never so once the branch has ended', () => {
    expect(summarise([change([migration(2)])], [], true).more).toBe(false);
    expect(summarise([change([migration(2)])], undefined, true).more).toBe(false);
  });
});

describe('summarise', () => {
  describe('the rows', () => {
    const FIRST = release('2026-12-10T09:00:00.000Z');
    const SECOND = release('2026-12-11T09:00:00.000Z');

    it('are every change above the newest deployed change, that change, and nothing older, on a server with no releases', () => {
      const changes = [change([migration(19)]), change([], true, { id: 'code' }), change([migration(18)]), change([migration(17)])];
      expect(shown(changes, [applied(18), applied(17)])).toEqual(['change-19', 'code', 'change-18']);
    });

    it('end with every change of the release that carried the newest deployed change', () => {
      const changes = [change([migration(19)], false, release('2026-12-12T09:00:00.000Z')), change([], true, { id: 'newer-code', ...SECOND }), change([migration(18)], false, SECOND), change([], true, { id: 'older-code', ...SECOND }), change([migration(17)], false, FIRST)];
      expect(shown(changes, [applied(18), applied(17)])).toEqual(['change-19', 'newer-code', 'change-18', 'older-code']);
    });

    it('pass over a release that added no migrations to reach the newest deployed change', () => {
      const changes = [change([], true, { id: 'code-2', ...SECOND }), change([], true, { id: 'code-1', ...SECOND }), change([migration(18)], false, FIRST), change([migration(17)], false, FIRST), change([migration(16)])];
      expect(shown(changes, [applied(18), applied(17), applied(16)])).toEqual(['code-2', 'code-1', 'change-18', 'change-17']);
    });

    it('are everything that was read when nothing is deployed or the server did not answer', () => {
      const changes = [change([migration(19)]), change([migration(18)])];
      expect(shown(changes, [])).toEqual(['change-19', 'change-18']);
      expect(shown(changes, undefined)).toEqual(['change-19', 'change-18']);
    });

  });

  describe('the level of the branch', () => {
    it('names only the namespaces found in the changes that were read', () => {
      const summary = summarise([change([migration(18)]), change([migration(17)])], [applied(17), applied(3, '2026-12-10T08:00:00.000Z', 'prices')], false);
      expect(summary.branch).toEqual([{ namespace: 'default', text: '18' }]);
      expect(summary.server).toEqual([
        { namespace: 'default', text: '17' },
        { namespace: 'prices', text: '3' },
      ]);
    });

    it('takes the level of the branch from every change read, shown or not', () => {
      const changes = [change([migration(18)], false, release('2026-12-11T09:00:00.000Z')), change([migration(3, 'prices')])];
      expect(summarise(changes, [applied(18), applied(3, '2026-12-10T08:00:00.000Z', 'prices')], false).branch).toEqual([
        { namespace: 'default', text: '18' },
        { namespace: 'prices', text: '3' },
      ]);
    });
  });

  describe('the status of a change', () => {
    it('is awaiting deployment since it was merged while the server has applied none of its migrations', () => {
      expect(statuses([change([migration(19)])], [applied(18)])).toEqual([['AWAITING', MERGED]]);
    });

    it('is merged for a change that only edits existing migrations, as for a change with no change type, whatever the server has applied and whichever package version it runs', () => {
      const edits = change([], false, { id: 'edits', changeTypes: ['MIGRATION_EDITS'] });
      const none = change([], false, { id: 'none', changeTypes: [] });
      const changes = [edits, none, change([migration(17)])];
      for (const reported of [undefined, [], [applied(17)]]) expect(statuses(changes, reported).slice(0, 2)).toEqual([['MERGED', MERGED], ['MERGED', MERGED]]);
      for (const running of ['1.0.0', '3.0.0', undefined]) {
        const summary = summarise(changes, [applied(17)], true, packages(running, { edits: '2.0.0', none: '2.0.0', 'change-17': '1.0.0' }));
        expect(summary.rows.slice(0, 2).map(({ status, version, notices }) => ({ status, version, notices }))).toEqual([{ status: 'MERGED', version: undefined, notices: [] }, { status: 'MERGED', version: undefined, notices: [] }]);
        expect(summary.pending).toBe(0);
      }
    });

    it('follows the migrations and the code of a change that also edits existing migrations', () => {
      const types = { changeTypes: ['MIGRATIONS' as const, 'CODE' as const, 'MIGRATION_EDITS' as const] };
      expect(statuses([change([migration(19)], true, types)], [applied(18)])).toEqual([['AWAITING', MERGED]]);
      expect(statuses([change([migration(18)], true, types)], [applied(18, '2026-12-10T08:00:00.000Z')])).toEqual([['DEPLOYED', '2026-12-10T08:00:00.000Z']]);
    });

    it('is deployed once the server has applied every migration, from when the server applied the last of them', () => {
      expect(statuses([change([migration(16), migration(17)])], [applied(17, '2026-12-10T08:00:02.000Z'), applied(16, '2026-12-10T08:00:01.000Z')])).toEqual([['DEPLOYED', '2026-12-10T08:00:02.000Z']]);
    });

    it('is deployed for a change with migrations and code once its migrations are applied', () => {
      expect(statuses([change([migration(16)], true)], [applied(16)])).toEqual([['DEPLOYED', '2026-12-10T08:00:00.000Z']]);
    });

    it('is merged for a change that adds no migrations, whatever the server has applied', () => {
      expect(statuses([change([], true)], [applied(16)])).toEqual([['MERGED', MERGED]]);
      expect(statuses([change([], true)], [])).toEqual([['MERGED', MERGED]]);
    });

    it('is partially deployed while the server has applied only some of its migrations, and says which', () => {
      const { rows } = summarise([change([migration(16), migration(17)])], [applied(16)]);
      expect(rows.map(({ status, at }) => [status, at])).toEqual([['PARTIAL', MERGED]]);
      expect(rows[0]?.migrations.map(({ level, applied: done }) => [level, done])).toEqual([
        [16, true],
        [17, false],
      ]);
    });

    it('matches a migration by its namespace and its level together', () => {
      expect(statuses([change([migration(3, 'prices')])], [applied(3, '2026-12-10T08:00:00.000Z', 'default')])).toEqual([['AWAITING', MERGED]]);
      expect(statuses([change([migration(3, 'prices')])], [applied(3, '2026-12-10T08:00:00.000Z', 'prices')])).toEqual([['DEPLOYED', '2026-12-10T08:00:00.000Z']]);
    });

    it("never takes one of Filby's own migrations for a migration of the change", () => {
      expect(statuses([change([migration(3, 'filby')])], [applied(3, '2026-12-10T08:00:00.000Z', 'filby')])).toEqual([['AWAITING', MERGED]]);
    });

    it('is still awaiting deployment when the server did not answer', () => {
      expect(statuses([change([migration(1)]), change([], true)], undefined)).toEqual([
        ['AWAITING', MERGED],
        ['MERGED', MERGED],
      ]);
    });
  });

  describe('the package version of a change', () => {
    it('is given for a change that includes code, and not for one that adds migrations only', () => {
      const changes = [change([migration(1)], false, { id: 'data' }), change([], true, { id: 'code' }), change([migration(2)], true, { id: 'both' }), change([], false, { id: 'neither' })];
      const versions = summarise(changes, [], true, packages('1.0.0', { data: '1.3.0', code: '1.3.0', both: '1.2.0', neither: '1.1.0' })).rows.map(({ version }) => version);
      expect(versions).toEqual([undefined, '1.3.0', '1.2.0', undefined]);
    });
  });

  describe('the count of pending changes', () => {
    it('counts the changes that are awaiting deployment or partially deployed', () => {
      const changes = [change([migration(20)]), change([migration(18), migration(19)]), change([], true), change([migration(17)])];
      expect(summarise(changes, [applied(18), applied(17)]).pending).toBe(2);
      expect(summarise(changes, [applied(20), applied(19), applied(18), applied(17)]).pending).toBe(0);
    });

    it('is unknown when the server did not answer', () => {
      expect(summarise([change([migration(1)])], undefined).pending).toBeUndefined();
    });

    it('is exact once a deployed change is held, whether or not its release is held in full', () => {
      const at = '2026-12-11T09:00:00.000Z';
      const held = [change([migration(20)]), change([migration(19)]), change([], true), change([migration(18)], false, release(at))];
      expect(summarise(held, [applied(18)], false)).toMatchObject({ pending: 2, exact: true, more: true });
      expect(summarise(held.slice(3), [applied(18)], false)).toMatchObject({ pending: 0, exact: true, more: true });
    });

    it('is exact at the end of the branch', () => {
      expect(summarise([change([migration(2)]), change([], true)], [], true)).toMatchObject({ pending: 1, exact: true });
      expect(summarise([change([], true)], [], true)).toMatchObject({ pending: 0, exact: true });
    });

    it('is a minimum while no deployed change is held and the branch has not ended', () => {
      expect(summarise([change([migration(2)]), change([], true)], [applied(1)], false)).toMatchObject({ pending: 1, exact: false });
      expect(summarise([change([], true)], [applied(1)], false)).toMatchObject({ pending: 0, exact: false });
    });
  });

  describe('migration levels', () => {
    it('gives the highest level on the branch and the highest the server has applied, as bare numbers for one namespace', () => {
      const summary = summarise([change([migration(17)]), change([migration(15), migration(16)])], [applied(15), applied(14), applied(31, '2026-12-10T08:00:00.000Z', 'filby')]);
      expect(summary.branch).toEqual([{ text: '17' }]);
      expect(summary.server).toEqual([{ text: '15' }]);
    });

    it('gives the levels a change adds as a number, a range, or the runs of an interrupted range', () => {
      const levels = summarise([change([migration(19)]), change([migration(17), migration(16)]), change([migration(11), migration(12), migration(14)]), change([], true)], []).rows.map((row) => row.levels);
      expect(levels).toEqual([[{ text: '19' }], [{ text: '16–17' }], [{ text: '11–12, 14' }], []]);
    });

    it('names each namespace once the branch and the server have more than one between them', () => {
      const summary = summarise([change([migration(17), migration(3, 'prices')]), change([migration(16)])], [applied(16), applied(2, '2026-12-10T08:00:00.000Z', 'prices')]);
      expect(summary.branch).toEqual([
        { namespace: 'default', text: '17' },
        { namespace: 'prices', text: '3' },
      ]);
      expect(summary.server).toEqual([
        { namespace: 'default', text: '16' },
        { namespace: 'prices', text: '2' },
      ]);
      expect(summary.rows.map((row) => row.levels)).toEqual([
        [
          { namespace: 'default', text: '17' },
          { namespace: 'prices', text: '3' },
        ],
        [{ namespace: 'default', text: '16' }],
      ]);
    });

    it('has none for a branch with no migrations, a server that has applied none, and a server that did not answer', () => {
      expect(summarise([change([], true)], [applied(31, '2026-12-10T08:00:00.000Z', 'filby')])).toMatchObject({ branch: [], server: [] });
      expect(summarise([change([migration(1)])], undefined).server).toBeUndefined();
    });
  });
});

describe('summarise with package versions', () => {
  const APPLIED = '2026-12-10T08:00:00.000Z';

  function standings(changes: Change[], reported: Applied[] | undefined, given: Packages | undefined) {
    return summarise(changes, reported, true, given).rows.map(({ status, at }) => [status, at]);
  }

  describe('the status of a change that is code only', () => {
    it('is awaiting deployment since it was merged while the server runs a lower version', () => {
      expect(standings([code('fix')], [], packages('1.4.2', { fix: '1.5.0' }))).toEqual([['AWAITING', MERGED]]);
    });

    it('is deployed once the version the server runs reaches its package version, and keeps the time it was merged', () => {
      expect(standings([code('fix')], [], packages('1.5.0', { fix: '1.5.0' }))).toEqual([['DEPLOYED', MERGED]]);
      expect(standings([code('fix')], [], packages('1.6.0', { fix: '1.5.0' }))).toEqual([['DEPLOYED', MERGED]]);
    });

    it('compares the versions as semantic versions', () => {
      expect(standings([code('fix')], [], packages('1.9.0', { fix: '1.10.0' }))).toEqual([['AWAITING', MERGED]]);
      expect(standings([code('fix')], [], packages('1.10.0', { fix: '1.9.0' }))).toEqual([['DEPLOYED', MERGED]]);
      expect(standings([code('fix')], [], packages('1.5.0-rc.1', { fix: '1.5.0' }))).toEqual([['AWAITING', MERGED]]);
      expect(standings([code('fix')], [], packages('1.5.0+build.7', { fix: '1.5.0' }))).toEqual([['DEPLOYED', MERGED]]);
    });

    it('is merged, as without package versions, while the version the server runs is not known', () => {
      expect(standings([code('fix')], [], packages(undefined, { fix: '1.5.0' }))).toEqual([['MERGED', MERGED]]);
    });

    it('is merged while its own package version was not read or could not be read', () => {
      expect(standings([code('fix')], [], packages('1.5.0', {}))).toEqual([['MERGED', MERGED]]);
      expect(standings([code('fix')], [], packages('1.5.0', { fix: null }))).toEqual([['MERGED', MERGED]]);
    });

    it('is merged while either version is not a semantic version, because the two cannot be compared', () => {
      for (const running of ['v1.5.0', '1.5', '1.5.0.123', 'main']) expect(standings([code('fix')], [], packages(running, { fix: '1.5.0' }))).toEqual([['MERGED', MERGED]]);
      for (const version of ['v1.5.0', '1.5', '1.5.0.123', 'main']) expect(standings([code('fix')], [], packages('1.5.0', { fix: version }))).toEqual([['MERGED', MERGED]]);
    });

    it('is merged with a driver that reads no package versions', () => {
      expect(standings([code('fix')], [], undefined)).toEqual([['MERGED', MERGED]]);
    });
  });

  describe('the status of a change with migrations and code', () => {
    const both = change([migration(16), migration(17)], true, { id: 'both' });

    it('is deployed only once its migrations are applied and the server runs its package version', () => {
      expect(standings([both], [applied(16), applied(17)], packages('1.5.0', { both: '1.5.0' }))).toEqual([['DEPLOYED', APPLIED]]);
    });

    it('is awaiting deployment while its migrations are applied and the server runs a lower version', () => {
      expect(standings([both], [applied(16), applied(17)], packages('1.4.2', { both: '1.5.0' }))).toEqual([['AWAITING', MERGED]]);
    });

    it('is awaiting deployment while the server runs its package version and has applied none of its migrations', () => {
      expect(standings([both], [], packages('1.5.0', { both: '1.5.0' }))).toEqual([['AWAITING', MERGED]]);
    });

    it('is partially deployed while only some of its migrations are applied, whatever version the server runs', () => {
      expect(standings([both], [applied(16)], packages('1.5.0', { both: '1.5.0' }))).toEqual([['PARTIAL', MERGED]]);
      expect(standings([both], [applied(16)], packages('1.4.2', { both: '1.5.0' }))).toEqual([['PARTIAL', MERGED]]);
    });

    it('goes by its migrations alone while either version is not known', () => {
      expect(standings([both], [applied(16), applied(17)], packages(undefined, { both: '1.5.0' }))).toEqual([['DEPLOYED', APPLIED]]);
      expect(standings([both], [applied(16), applied(17)], packages('1.4.2', { both: null }))).toEqual([['DEPLOYED', APPLIED]]);
      expect(standings([both], [applied(16), applied(17)], packages('1.4.2', {}))).toEqual([['DEPLOYED', APPLIED]]);
    });
  });

  describe('the status of a change with migrations only', () => {
    it('never depends on the version the server runs', () => {
      const only = change([migration(16)], false, { id: 'only' });
      expect(standings([only], [applied(16)], packages('1.4.2', { only: '1.5.0' }))).toEqual([['DEPLOYED', APPLIED]]);
      expect(standings([only], [], packages('1.5.0', { only: '1.5.0' }))).toEqual([['AWAITING', MERGED]]);
    });
  });

  describe('the package version of a row and of the branch', () => {
    it('gives each row the version that was read for its change, and none where the read failed or was not made', () => {
      const { rows } = summarise([code('one'), code('two'), code('three')], [], true, packages('1.5.0', { one: '1.5.1', two: null }));
      expect(rows.map(({ version, notices }) => [version, notices])).toEqual([
        ['1.5.1', []],
        [undefined, ['VERSION']],
        [undefined, []],
      ]);
    });

    it('gives every row a version whether or not the version the server runs is known', () => {
      expect(summarise([code('one')], [], true, packages(undefined, { one: '1.5.1' })).rows[0]?.version).toBe('1.5.1');
    });

    it('takes the version of the branch from its newest change', () => {
      expect(summarise([code('one'), code('two')], [], true, packages('1.5.0', { one: '1.5.1', two: '1.5.0' })).version).toBe('1.5.1');
    });

    it('has no version for the branch when its newest change has none, the branch is empty, or the driver reads none', () => {
      expect(summarise([code('one'), code('two')], [], true, packages('1.5.0', { one: null, two: '1.5.0' })).version).toBeUndefined();
      expect(summarise([], [], true, packages('1.5.0', {})).version).toBeUndefined();
      expect(summarise([code('one')], [], true).version).toBeUndefined();
      expect(summarise([code('one')], [], true).rows[0]).toMatchObject({ notices: [] });
    });
  });

  describe('the rows and the count of pending changes', () => {
    const at = '2026-12-11T09:00:00.000Z';
    const versions = { 'change-19': '1.6.0', fix: '1.5.2', 'change-18': '1.5.1', tidy: '1.5.0', 'change-17': '1.4.9' };
    const held = [change([migration(19)]), code('fix'), change([migration(18)]), code('tidy'), change([migration(17)])];

    function summary(running: string | undefined, reported: Applied[], changes = held, ended = false) {
      const { rows, pending, exact, more: further } = summarise(changes, reported, ended, packages(running, versions));
      return { shown: rows.map(({ change: { id }, status }) => [id, status]), pending, exact, more: further };
    }

    it('end where they would without package versions while no change that was read has a version', () => {
      const unread: Record<string, string | null>[] = [{}, { 'change-19': null, fix: null, 'change-18': null, tidy: null, 'change-17': null }];
      for (const none of unread) {
        const { rows, pending, exact, more: further } = summarise(held, [applied(18), applied(17)], false, packages('1.5.0', none));
        expect({ shown: rows.map(({ change: { id }, status }) => [id, status]), pending, exact, more: further }).toEqual({
          shown: [
            ['change-19', 'AWAITING'],
            ['fix', 'MERGED'],
            ['change-18', 'DEPLOYED'],
          ],
          pending: 1,
          exact: false,
          more: false,
        });
      }
    });

    it('are not exact while a change that includes code among them has no version to compare with the version the server runs, and still say where they stand', () => {
      const changes = [code('fix'), change([migration(18)]), code('tidy'), change([migration(17)])];
      const given = (running: string | undefined, fix: string | null | undefined) => packages(running, { ...versions, fix } as Record<string, string | null>);
      for (const fix of [undefined, null, 'next']) {
        const summary = summarise(changes, [applied(18), applied(17)], false, given('1.5.1', fix));
        expect(summary).toMatchObject({ pending: 0, exact: false, more: false });
        expect(summary.rows.map(({ status }) => status)).toEqual(['MERGED', 'DEPLOYED']);
        expect(standingOf(summary)).toEqual({ partial: false, awaiting: false });
        expect(summarise(changes, [applied(18), applied(17)], true, given('1.5.1', fix)).exact).toBe(false);
      }
      expect(summarise(changes, [applied(18), applied(17)], false, given('1.5.2', '1.5.2'))).toMatchObject({ pending: 0, exact: true });
    });

    it('are exact by migrations alone where the version the server runs is not known or is not a semantic version, or the driver reads no versions', () => {
      const changes = [code('fix'), change([migration(18)])];
      expect(summarise(changes, [applied(18)], false, packages(undefined, {}))).toMatchObject({ pending: 0, exact: true });
      expect(summarise(changes, [applied(18)], false, packages('v1.5.0', {}))).toMatchObject({ pending: 0, exact: true });
      expect(summarise(changes, [applied(18)], false)).toMatchObject({ pending: 0, exact: true });
    });

    it('are exact when the only changes without a version to compare hold no code', () => {
      expect(summarise([change([migration(18)]), change([migration(17)])], [applied(18), applied(17)], false, packages('1.5.1', {}))).toMatchObject({ pending: 0, exact: true });
    });

    it('end where they would without package versions while the server runs a version that is not a semantic version', () => {
      expect(summary('v1.5.0', [applied(18), applied(17)])).toEqual({
        shown: [
          ['change-19', 'AWAITING'],
          ['fix', 'MERGED'],
          ['change-18', 'DEPLOYED'],
        ],
        pending: 1,
        exact: true,
        more: false,
      });
    });

    it('pass over a change whose version is not a semantic version when looking for the version the server runs', () => {
      const { rows, exact } = summarise(held, [applied(18), applied(17)], false, packages('1.5.1', { ...versions, 'change-18': 'next' }));
      expect(rows.map(({ change: { id }, status }) => [id, status])).toEqual([
        ['change-19', 'AWAITING'],
        ['fix', 'AWAITING'],
        ['change-18', 'DEPLOYED'],
        ['tidy', 'DEPLOYED'],
      ]);
      expect(exact).toBe(true);
    });

    it('count a change that is code only and awaiting deployment', () => {
      expect(summary('1.5.1', [applied(18), applied(17)])).toMatchObject({ pending: 2, exact: true });
    });

    it('do not end at a change whose migrations are applied while an older change may hold code the server does not run', () => {
      expect(summary('1.4.8', [applied(18), applied(17)])).toEqual({
        shown: [
          ['change-19', 'AWAITING'],
          ['fix', 'AWAITING'],
          ['change-18', 'DEPLOYED'],
          ['tidy', 'AWAITING'],
          ['change-17', 'DEPLOYED'],
        ],
        pending: 3,
        exact: false,
        more: true,
      });
    });

    it('do not end at a change whose version the server runs while an older change may add a migration the server has not applied', () => {
      expect(summary('1.5.2', [], held.slice(1))).toEqual({
        shown: [
          ['fix', 'DEPLOYED'],
          ['change-18', 'AWAITING'],
          ['tidy', 'DEPLOYED'],
          ['change-17', 'AWAITING'],
        ],
        pending: 2,
        exact: false,
        more: true,
      });
    });

    it('end at the older of the newest change with its migrations applied and the newest change the server runs the version of', () => {
      expect(summary('1.5.0', [applied(18), applied(17)])).toEqual({
        shown: [
          ['change-19', 'AWAITING'],
          ['fix', 'AWAITING'],
          ['change-18', 'DEPLOYED'],
          ['tidy', 'DEPLOYED'],
        ],
        pending: 2,
        exact: true,
        more: false,
      });
      expect(summary('1.5.2', [applied(17)])).toEqual({
        shown: [
          ['change-19', 'AWAITING'],
          ['fix', 'DEPLOYED'],
          ['change-18', 'AWAITING'],
          ['tidy', 'DEPLOYED'],
          ['change-17', 'DEPLOYED'],
        ],
        pending: 2,
        exact: true,
        more: false,
      });
    });

    describe('with a change that has code and the package version of the change before it', () => {
      const shared = [code('second'), code('first'), change([migration(17)])];
      const given = { second: '1.5.0', first: '1.5.0', 'change-17': '1.4.9' };
      const read = (running: string, versions: Record<string, string | null> = given, changes = shared, ended = false) => {
        const { rows, pending, exact, more: further } = summarise(changes, [applied(17)], ended, packages(running, versions));
        return { shown: rows.map(({ change: { id }, status }) => [id, status]), pending, exact, more: further };
      };

      it('cannot tell whether a server on that version runs the later change', () => {
        expect(read('1.5.0')).toEqual({
          shown: [
            ['second', 'MERGED'],
            ['first', 'DEPLOYED'],
            ['change-17', 'DEPLOYED'],
          ],
          pending: 0,
          exact: false,
          more: false,
        });
      });

      it('can tell when the server runs a higher or a lower version', () => {
        expect(read('1.5.1')).toMatchObject({
          shown: [
            ['second', 'DEPLOYED'],
            ['first', 'DEPLOYED'],
            ['change-17', 'DEPLOYED'],
          ],
          pending: 0,
          exact: true,
        });
        expect(read('1.4.9', given, shared, true)).toMatchObject({
          shown: [
            ['second', 'AWAITING'],
            ['first', 'AWAITING'],
            ['change-17', 'DEPLOYED'],
          ],
          pending: 2,
          exact: true,
        });
      });

      it('cannot tell while the version of the change before has not been read', () => {
        expect(read('1.5.0', { second: '1.5.0', first: '1.5.0' }).shown[1]).toEqual(['first', 'MERGED']);
        expect(read('1.5.0', { ...given, 'change-17': null }).shown[1]).toEqual(['first', 'MERGED']);
      });

      it('can tell once the server has applied the migrations of that change or of a newer one', () => {
        const migrated = [change([migration(18)]), ...shared];
        const { rows, exact } = summarise(migrated, [applied(18), applied(17)], false, packages('1.5.0', { ...given, 'change-18': '1.5.0' }));
        expect(rows.map(({ change: { id }, status }) => [id, status])).toEqual([['change-18', 'DEPLOYED']]);
        expect(exact).toBe(true);
        expect(summarise(migrated, [applied(17)], false, packages('1.5.0', { ...given, 'change-18': '1.5.0' })).rows[1]).toMatchObject({ status: 'MERGED' });
      });

      it('reads on for the change before the last one read, and takes the oldest change of the branch by its version', () => {
        expect(read('1.5.0', given, shared.slice(0, 2))).toMatchObject({
          shown: [
            ['second', 'MERGED'],
            ['first', 'MERGED'],
          ],
          exact: false,
          more: true,
        });
        expect(read('1.5.0', given, shared.slice(1, 2), true)).toMatchObject({ shown: [['first', 'DEPLOYED']], pending: 0, exact: true });
      });
    });

    it('take a change with migrations only as proof of the version the server runs, by its package version', () => {
      expect(summary('1.5.1', [applied(18), applied(17)], [change([migration(19)]), change([migration(18)]), change([migration(17)])])).toMatchObject({
        shown: [
          ['change-19', 'AWAITING'],
          ['change-18', 'DEPLOYED'],
        ],
        pending: 1,
        exact: true,
      });
    });

    it('end with every change of the release that carried the last of them', () => {
      const carried = [code('fix', release(at)), change([migration(18)], false, release(at)), code('tidy', release(at)), change([migration(17)])];
      expect(summary('1.5.2', [applied(18), applied(17)], carried).shown.map(([id]) => id)).toEqual(['fix', 'change-18', 'tidy']);
    });

    it('go by the migrations alone, as without package versions, while the version the server runs is not known', () => {
      expect(summary(undefined, [applied(18), applied(17)])).toEqual({
        shown: [
          ['change-19', 'AWAITING'],
          ['fix', 'MERGED'],
          ['change-18', 'DEPLOYED'],
        ],
        pending: 1,
        exact: true,
        more: false,
      });
    });

    it('are exact at the end of the branch whatever was read', () => {
      expect(summary('1.4.9', [], held, true)).toMatchObject({ pending: 5, exact: true, more: false });
    });

    it('are a minimum while the reading holds only code the server does not run', () => {
      expect(summary('1.4.9', [applied(17)], [code('fix'), code('tidy')])).toMatchObject({ pending: 2, exact: false, more: true });
    });
  });
});
