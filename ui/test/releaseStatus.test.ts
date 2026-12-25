import type { Change } from '@filby/driver-interface';
import { describe, expect, it } from 'vitest';

import { type Applied, summarise, wanted } from '../src/releases';

const ADA = { id: 'ada', name: 'Ada Okafor' };
const MERGED = '2026-12-09T14:05:00.000Z';

function migration(level: number, namespace = 'default') {
  return { namespace, level, name: `${String(level).padStart(4, '0')}.change.yaml` };
}

function change(migrations: ReturnType<typeof migration>[], changesOtherThanMigrations = false, overrides: Partial<Change> = {}): Change {
  return { id: `change-${migrations.map(({ level }) => level).join('-') || 'code'}`, title: 'A change', comment: '', migrations, changesOtherThanMigrations, author: ADA, since: MERGED, ...overrides };
}

function applied(level: number, at = '2026-12-10T08:00:00.000Z', namespace = 'default'): Applied {
  return { namespace, level, applied: at };
}

function statuses(changes: Change[], reported: Applied[] | undefined) {
  return summarise(changes, reported).rows.map(({ status, at }) => [status, at]);
}

const BEN = { id: 'ben', name: 'Ben Hughes' };

function release(approvedAt: string, proposer = BEN, approver = ADA) {
  return { release: { proposer, approver, approvedAt } };
}

function shown(changes: Change[], reported: Applied[] | undefined, ended = true) {
  return summarise(changes, reported, ended).rows.map(({ change: { id } }) => id);
}

describe('wanted', () => {
  const FIRST = release('2026-12-10T09:00:00.000Z');
  const SECOND = release('2026-12-11T09:00:00.000Z');

  it('wants more until the reading holds a change whose migrations the server has all applied', () => {
    expect(wanted([change([migration(18)]), change([], true), change([migration(16), migration(17)])], [applied(16)])).toBe(true);
    expect(wanted([change([migration(18)]), change([migration(17)])], [applied(17)])).toBe(false);
  });

  it('wants more until it holds a change from outside the release that carried that change', () => {
    const carried = [change([migration(18)], false, SECOND), change([], true, SECOND)];
    expect(wanted(carried, [applied(18)])).toBe(true);
    expect(wanted([...carried, change([migration(17)], false, FIRST)], [applied(18)])).toBe(false);
    expect(wanted([...carried, change([migration(17)])], [applied(18)])).toBe(false);
  });

  it('tells releases apart by who proposed them, who approved them and when', () => {
    const at = '2026-12-11T09:00:00.000Z';
    const top = change([migration(18)], false, release(at));
    expect(wanted([top, change([migration(17)], false, release(at))], [applied(18)])).toBe(true);
    expect(wanted([top, change([migration(17)], false, release(at, ADA, BEN))], [applied(18)])).toBe(false);
    expect(wanted([top, change([migration(17)], false, release(at, BEN, BEN))], [applied(18)])).toBe(false);
    expect(wanted([top, change([migration(17)], false, release('2026-12-11T09:00:01.000Z'))], [applied(18)])).toBe(false);
  });

  it('always wants more when the server did not say what it has applied, or has applied nothing', () => {
    expect(wanted([change([migration(2)]), change([migration(1)])], undefined)).toBe(true);
    expect(wanted([change([migration(2)]), change([migration(1)])], [])).toBe(true);
    expect(wanted([change([], true)], [applied(1)])).toBe(true);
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

    it('count only as a floor for the pending changes when the reading stopped before a deployed change or the end of the branch', () => {
      const changes = [change([migration(19)]), change([migration(18)])];
      expect(summarise(changes, [applied(1)], false)).toMatchObject({ pending: 2, atLeast: true });
      expect(summarise(changes, [applied(1)], true)).toMatchObject({ pending: 2, atLeast: false });
      expect(summarise(changes, [applied(18)], false)).toMatchObject({ pending: 1, atLeast: false });
    });
  });

  describe('a reading that stopped at the newest deployed release', () => {
    it('takes a namespace it did not reach to be on the branch at the level the server has applied', () => {
      const summary = summarise([change([migration(18)]), change([migration(17)])], [applied(17), applied(3, '2026-12-10T08:00:00.000Z', 'prices')], false);
      expect(summary.branch).toEqual([
        { namespace: 'default', text: '18' },
        { namespace: 'prices', text: '3' },
      ]);
      expect(summary.pending).toBe(1);
    });

    it('does not do so when the whole branch was read, when nothing read is deployed, or when the server did not answer', () => {
      expect(summarise([change([migration(18)]), change([migration(17)])], [applied(17), applied(3, '2026-12-10T08:00:00.000Z', 'prices')]).branch).toEqual([{ namespace: 'default', text: '18' }]);
      expect(summarise([change([migration(18)])], [applied(17), applied(3, '2026-12-10T08:00:00.000Z', 'prices')], false).branch).toEqual([{ namespace: 'default', text: '18' }]);
      expect(summarise([change([migration(18)])], undefined, false).branch).toEqual([{ text: '18' }]);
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

  describe('the type of a change', () => {
    it('says whether the change adds migrations, code or both', () => {
      const types = summarise([change([migration(1)]), change([], true), change([migration(2)], true), change([])], []).rows.map(({ type }) => type);
      expect(types).toEqual(['Migrations only', 'Code only', 'Migrations and code', undefined]);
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
