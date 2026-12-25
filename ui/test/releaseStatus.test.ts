import type { Change } from '@filby/driver-interface';
import { describe, expect, it } from 'vitest';

import { type Applied, summarise } from '../src/releases';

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

describe('summarise', () => {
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
