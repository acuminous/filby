import type { Change, Draft } from '@filby/driver-interface';
import { describe, expect, it } from 'vitest';

import { type Applied, type Proposal, arrive, markerOf, standingOf, summarise } from '../src/releases';

const ADA = { id: 'ada', name: 'Ada Okafor' };
const BEN = { id: 'ben', name: 'Ben Hughes' };
const MERGED = '2026-12-09T14:05:00.000Z';
const PROPOSED = '2026-12-11T09:40:00.000Z';

function migration(level: number, namespace = 'default') {
  return { namespace, level, name: `${String(level).padStart(4, '0')}.change.yaml` };
}

function change(levels: number[], overrides: Partial<Change> = {}): Change {
  return { id: `change-${levels.join('-') || 'code'}`, title: 'A change', comment: '', migrations: levels.map((level) => migration(level)), changesOtherThanMigrations: levels.length === 0, author: ADA, since: MERGED, ...overrides };
}

function draft(id: string, overrides: Partial<Draft> = {}): Draft {
  return { id, title: 'A draft', comment: '', migrations: [migration(20)], changesOtherThanMigrations: false, state: 'DRAFT', author: ADA, preparedAt: '2026-12-08T13:10:00.000Z', ...overrides };
}

function applied(...levels: number[]): Applied[] {
  return levels.map((level) => ({ namespace: 'default', level, applied: '2026-12-10T08:00:00.000Z' }));
}

function proposal(...changes: string[]): Proposal {
  return { id: 'release-1', proposer: BEN, proposedAt: PROPOSED, changes };
}

function available(present: Change[], reported: Applied[] | undefined, changes: Change[], proposed?: Proposal, upstream?: Applied[]) {
  return arrive({ drafts: [], available: changes, proposal: proposed }, summarise(present, reported), upstream);
}

describe('the rows for what is on its way to a server', () => {
  describe('drafts', () => {
    it('gives a draft the status Draft and the time it was prepared', () => {
      const [row] = arrive({ drafts: [draft('draft-1')], available: [] }, summarise([], applied()), undefined);
      expect(row).toMatchObject({ key: 'draft/draft-1', status: 'DRAFT', at: '2026-12-08T13:10:00.000Z', type: 'Migrations only', levels: [{ text: '20' }], warned: false });
      expect(row?.proposer).toBeUndefined();
    });

    it('gives a proposed draft the status Awaiting approval, with who proposed it and when', () => {
      const [row] = arrive({ drafts: [draft('draft-1', { state: 'PROPOSED', proposer: BEN, proposedAt: PROPOSED })], available: [] }, summarise([], applied()), undefined);
      expect(row).toMatchObject({ status: 'PROPOSED', at: PROPOSED, proposer: BEN });
    });

    it('keeps the order the driver gave, and has a status whether or not the server has answered', () => {
      const rows = arrive({ drafts: [draft('draft-2'), draft('draft-1')], available: [] }, summarise([change([15])], undefined), undefined);
      expect(rows.map(({ key, status }) => [key, status])).toEqual([
        ['draft/draft-2', 'DRAFT'],
        ['draft/draft-1', 'DRAFT'],
      ]);
    });

    it('leaves out a draft that is already among the changes on the branch', () => {
      const rows = arrive({ drafts: [draft('draft-2'), draft('change-15')], available: [] }, summarise([change([15])], applied()), undefined);
      expect(rows.map(({ key }) => key)).toEqual(['draft/draft-2']);
    });
  });

  describe('available changes', () => {
    it('gives a change the status Available and the time it reached the upstream', () => {
      const [row] = available([change([15])], applied(15), [change([16, 17])]);
      expect(row).toMatchObject({ key: 'available/change-16-17', status: 'AVAILABLE', at: MERGED, levels: [{ text: '16–17' }] });
    });

    it('gives the changes of the proposed release the status Awaiting approval, and blocks the rest', () => {
      const rows = available([change([15])], applied(15), [change([18]), change([17]), change([16])], proposal('change-17', 'change-16'));
      expect(rows.map(({ status, at, proposer }) => [status, at, proposer?.id])).toEqual([
        ['BLOCKED_BY_PROPOSAL', MERGED, undefined],
        ['PROPOSED', PROPOSED, 'ben'],
        ['PROPOSED', PROPOSED, 'ben'],
      ]);
    });

    it('blocks every change while a change on the branch is awaiting deployment', () => {
      const rows = available([change([16]), change([15])], applied(15), [change([18]), change([17])]);
      expect(rows.map(({ status }) => status)).toEqual(['BLOCKED_BY_DEPLOYMENT', 'BLOCKED_BY_DEPLOYMENT']);
    });

    it('blocks every change while a change on the branch is partially deployed, which comes before any other block', () => {
      const rows = available([change([18]), change([16, 17]), change([15])], applied(15, 16), [change([20]), change([19])], proposal('change-19'));
      expect(rows.map(({ status }) => status)).toEqual(['BLOCKED_BY_PARTIAL', 'PROPOSED']);
    });

    it('names a proposal before a deployment as what blocks a change', () => {
      const rows = available([change([16]), change([15])], applied(15), [change([18]), change([17])], proposal('change-17'));
      expect(rows.map(({ status }) => status)).toEqual(['BLOCKED_BY_PROPOSAL', 'PROPOSED']);
    });

    it('gives no status that depends on the server while the server has not answered', () => {
      const rows = available([change([16]), change([15])], undefined, [change([19]), change([18]), change([17])], proposal('change-17'));
      expect(rows.map(({ status }) => status)).toEqual(['BLOCKED_BY_PROPOSAL', 'BLOCKED_BY_PROPOSAL', 'PROPOSED']);
      expect(available([change([15])], undefined, [change([17])]).map(({ status }) => status)).toEqual([undefined]);
    });

    it('gives no status that depends on the server while the changes read so far add no migrations and the branch has more', () => {
      const rows = arrive({ drafts: [], available: [change([17])] }, summarise([change([]), change([])], applied(15), false), undefined);
      expect(rows.map(({ status }) => status)).toEqual([undefined]);
    });

    it('leaves out a change that is already on the branch', () => {
      expect(available([change([16]), change([15])], applied(15, 16), [change([17]), change([16])]).map(({ key }) => key)).toEqual(['available/change-17']);
    });

    it('warns of a change with a migration that the upstream server has not applied, whatever its status', () => {
      const rows = available([change([15])], applied(15), [change([19]), change([17, 18]), change([]), change([16])], proposal('change-16'), applied(15, 16, 17));
      expect(rows.map(({ status, warned }) => [status, warned])).toEqual([
        ['BLOCKED_BY_PROPOSAL', true],
        ['BLOCKED_BY_PROPOSAL', true],
        ['BLOCKED_BY_PROPOSAL', false],
        ['PROPOSED', false],
      ]);
    });

    it('matches a migration to the upstream server by its namespace and its level together', () => {
      const prices = change([], { id: 'prices', migrations: [migration(15, 'prices')], changesOtherThanMigrations: false });
      expect(available([], applied(), [prices], undefined, applied(15)).map(({ warned }) => warned)).toEqual([true]);
    });

    it('warns of nothing while the upstream server has not answered', () => {
      expect(available([], applied(), [change([16])], undefined, undefined).map(({ warned }) => warned)).toEqual([false]);
    });

    it('names the namespace of each level when the changes span more than one', () => {
      const prices = change([], { id: 'prices', migrations: [migration(3, 'prices')], changesOtherThanMigrations: false });
      expect(available([change([15])], applied(15), [prices]).map(({ levels }) => levels)).toEqual([[{ namespace: 'prices', text: '3' }]]);
    });
  });
});

describe('what a server has outstanding', () => {
  it('says whether a change is partially deployed and whether one is awaiting deployment', () => {
    expect(standingOf(summarise([change([18]), change([16, 17]), change([15])], applied(15, 16)))).toEqual({ partial: true, awaiting: true });
    expect(standingOf(summarise([change([16]), change([15])], applied(15)))).toEqual({ partial: false, awaiting: true });
    expect(standingOf(summarise([change([]), change([15])], applied(15)))).toEqual({ partial: false, awaiting: false });
  });

  it('says nothing while the server has not answered', () => {
    expect(standingOf(summarise([change([15])], undefined))).toBeUndefined();
  });

  it('says nothing while the changes read so far add no migrations and the branch has more, because an older change may be awaiting deployment', () => {
    expect(standingOf(summarise([change([]), change([])], applied(15), false))).toBeUndefined();
    expect(standingOf(summarise([change([]), change([])], applied(15), true))).toEqual({ partial: false, awaiting: false });
    expect(standingOf(summarise([change([]), change([16])], applied(15), false))).toEqual({ partial: false, awaiting: true });
  });
});

describe('the marker on a Releases entry', () => {
  const CLEAR = { partial: false, awaiting: false };
  const NOTHING = { toPropose: false, toApprove: false };

  it('is amber while a release is partially deployed, whatever is waiting', () => {
    expect(markerOf({ partial: true, awaiting: false }, { toPropose: true, toApprove: true }, true)).toBe('amber');
    expect(markerOf({ partial: true, awaiting: true }, undefined, true)).toBe('amber');
  });

  it('is blue while something can be proposed or a proposal by someone else awaits approval', () => {
    expect(markerOf(CLEAR, { toPropose: true, toApprove: false }, true)).toBe('blue');
    expect(markerOf(CLEAR, { toPropose: false, toApprove: true }, true)).toBe('blue');
    expect(markerOf(undefined, { toPropose: true, toApprove: false }, true)).toBe('blue');
  });

  it('is absent when nothing is waiting for the user', () => {
    expect(markerOf(CLEAR, NOTHING, true)).toBeUndefined();
    expect(markerOf(CLEAR, undefined, true)).toBeUndefined();
    expect(markerOf(undefined, undefined, false)).toBeUndefined();
  });

  it('is absent when the only thing outstanding is a release that is awaiting deployment', () => {
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: true, toApprove: false }, true)).toBeUndefined();
  });

  it('is blue for a draft on a first server while a change there is awaiting deployment, because a draft is not blocked', () => {
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: true, toApprove: false }, false)).toBe('blue');
  });

  it('is blue for a proposal to approve while a release is awaiting deployment', () => {
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: false, toApprove: true }, true)).toBe('blue');
  });
});
