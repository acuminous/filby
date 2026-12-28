import type { Change, Draft } from '@filby/driver-interface';
import { describe, expect, it } from 'vitest';

import { type Applied, type Packages, type Proposal, arrive, markerOf, standingOf, summarise } from '../src/releases';

const ADA = { id: 'ada', name: 'Ada Okafor' };
const BEN = { id: 'ben', name: 'Ben Hughes' };
const MERGED = '2026-12-09T14:05:00.000Z';
const PROPOSED = '2026-12-11T09:40:00.000Z';

function migration(level: number, namespace = 'default') {
  return { namespace, level, name: `${String(level).padStart(4, '0')}.change.yaml` };
}

function change(levels: number[], overrides: Partial<Change> = {}): Change {
  return { id: `change-${levels.join('-') || 'code'}`, title: 'A change', comment: '', migrations: levels.map((level) => migration(level)), changeTypes: levels.length === 0 ? ['CODE'] : ['MIGRATIONS'], author: ADA, since: MERGED, ...overrides };
}

function draft(id: string, overrides: Partial<Draft> = {}): Draft {
  return { id, title: 'A draft', comment: '', migrations: [migration(20)], changeTypes: ['MIGRATIONS'], state: 'DRAFT', author: ADA, preparedAt: '2026-12-08T13:10:00.000Z', ...overrides };
}

function applied(...levels: number[]): Applied[] {
  return levels.map((level) => ({ namespace: 'default', level, applied: '2026-12-10T08:00:00.000Z' }));
}

function proposal(...changes: string[]): Proposal {
  return { id: 'release-1', state: 'PROPOSED', proposer: BEN, proposedAt: PROPOSED, approvals: [], changes };
}

function available(present: Change[], reported: Applied[] | undefined, changes: Change[], proposed?: Proposal, upstream?: Applied[]) {
  return arrive({ drafts: [], available: changes, proposal: proposed }, summarise(present, reported), upstream);
}

describe('the rows for what is on its way to a server', () => {
  describe('drafts', () => {
    it('gives a draft the status Draft and the time it was prepared', () => {
      const [row] = arrive({ drafts: [draft('draft-1')], available: [] }, summarise([], applied()), undefined);
      expect(row).toMatchObject({ key: 'draft/draft-1', status: 'DRAFT', at: '2026-12-08T13:10:00.000Z', levels: [{ text: '20' }], notices: [] });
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
    it('gives a change that only edits existing migrations no warning and no package version, as for a change with no change type, whatever the upstream server has applied and runs', () => {
      const edits = change([], { id: 'edits', changeTypes: ['MIGRATION_EDITS'] });
      const none = change([], { id: 'none', changeTypes: [] });
      const code = change([], { id: 'code' });
      const versions: Packages = { running: '1.0.0', versions: new Map([['edits', '2.0.0'], ['none', '2.0.0'], ['code', '2.0.0'], ['change-15', '1.0.0']]) };
      const rows = arrive({ drafts: [], available: [edits, none, code] }, summarise([change([15])], applied(15)), applied(15), versions);
      expect(rows.map(({ status, version, notices }) => ({ status, version, notices }))).toEqual([
        { status: 'AVAILABLE', version: undefined, notices: [] },
        { status: 'AVAILABLE', version: undefined, notices: [] },
        { status: 'AVAILABLE', version: '2.0.0', notices: ['UNDEPLOYED'] },
      ]);
    });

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
      expect(rows.map(({ status, notices }) => [status, notices])).toEqual([
        ['BLOCKED_BY_PROPOSAL', ['UNDEPLOYED']],
        ['BLOCKED_BY_PROPOSAL', ['UNDEPLOYED']],
        ['BLOCKED_BY_PROPOSAL', []],
        ['PROPOSED', []],
      ]);
    });

    it('matches a migration to the upstream server by its namespace and its level together', () => {
      const prices = change([], { id: 'prices', migrations: [migration(15, 'prices')], changeTypes: ['MIGRATIONS'] });
      expect(available([], applied(), [prices], undefined, applied(15)).map(({ notices }) => notices)).toEqual([['UNDEPLOYED']]);
    });

    it('warns of nothing while the upstream server has not answered', () => {
      expect(available([], applied(), [change([16])], undefined, undefined).map(({ notices }) => notices)).toEqual([[]]);
    });

    describe('with package versions', () => {
      const fix = change([], { id: 'fix' });
      const both = change([17], { id: 'both', changeTypes: ['MIGRATIONS', 'CODE'] });
      const only = change([18], { id: 'only' });

      function noted(changes: Change[], given: Packages | undefined, upstream: Applied[] | undefined = applied(15, 16, 17, 18)) {
        return arrive({ drafts: [draft('draft-1')], available: changes }, summarise([change([15])], applied(15)), upstream, given).map(({ change: { id }, version, notices }) => [id, version, notices]);
      }

      function packages(running: string | undefined, versions: Record<string, string | null>): Packages {
        return { running, versions: new Map(Object.entries(versions)) };
      }

      it('gives each available change that includes code its package version, and a change with migrations only or a draft none', () => {
        expect(noted([fix, only], packages('1.6.0', { fix: '1.5.2', only: '1.5.1', 'draft-1': '1.7.0' }))).toEqual([
          ['draft-1', undefined, []],
          ['fix', '1.5.2', []],
          ['only', undefined, []],
        ]);
      });

      it('gives no warning about code while either version is not a semantic version', () => {
        expect(noted([fix], packages('v1.5.1', { fix: '1.5.2' }))[1]).toEqual(['fix', '1.5.2', []]);
        expect(noted([fix], packages('1.5.1', { fix: '1.5.2.1' }))[1]).toEqual(['fix', '1.5.2.1', []]);
        expect(noted([both], packages('1.5', { both: '1.5.2' }), applied(15, 16))[1]).toEqual(['both', '1.5.2', ['UNDEPLOYED']]);
      });

      it('warns of a change that includes code with a package version above the lowest version the upstream server runs', () => {
        expect(noted([fix], packages('1.5.1', { fix: '1.5.2' }))[1]).toEqual(['fix', '1.5.2', ['UNDEPLOYED']]);
        expect(noted([fix], packages('1.9.0', { fix: '1.10.0' }))[1]).toEqual(['fix', '1.10.0', ['UNDEPLOYED']]);
      });

      it('does not warn of a change with the version the upstream server runs, or a lower one', () => {
        expect(noted([fix], packages('1.5.2', { fix: '1.5.2' }))[1]).toEqual(['fix', '1.5.2', []]);
        expect(noted([fix], packages('1.10.0', { fix: '1.9.0' }))[1]).toEqual(['fix', '1.9.0', []]);
      });

      it('warns that the code may not be deployed when a change shares the version the upstream server runs with the change before it', () => {
        expect(noted([fix, only], packages('1.5.2', { fix: '1.5.2', only: '1.5.2' }), applied(15))[1]).toEqual(['fix', '1.5.2', ['UNCERTAIN']]);
        expect(noted([fix], packages('1.5.2', { fix: '1.5.2', 'change-15': '1.5.2' }))[1]).toEqual(['fix', '1.5.2', ['UNCERTAIN']]);
      });

      it('warns of migrations and code when a change shares that version and the upstream server has not applied its migrations', () => {
        expect(noted([both, only], packages('1.5.2', { both: '1.5.2', only: '1.5.2' }), applied(15, 16))[1]).toEqual(['both', '1.5.2', ['UNDEPLOYED']]);
        expect(noted([both, only], packages('1.5.2', { both: '1.5.2', only: '1.5.1' }), applied(15, 16))[1]).toEqual(['both', '1.5.2', ['UNDEPLOYED']]);
      });

      it('does not warn of a shared version once the upstream server runs a higher one, or has applied the migrations of the change or of a newer one', () => {
        expect(noted([fix, only], packages('1.5.3', { fix: '1.5.2', only: '1.5.2' }), applied(15))[1]).toEqual(['fix', '1.5.2', []]);
        expect(noted([both, only], packages('1.5.2', { both: '1.5.2', only: '1.5.2' }), applied(15, 17))[1]).toEqual(['both', '1.5.2', []]);
        expect(noted([only, fix, both], packages('1.5.2', { only: '1.5.2', fix: '1.5.2', both: '1.5.2' }), applied(15, 17, 18))[2]).toEqual(['fix', '1.5.2', []]);
      });

      it('does not warn about code of a change that adds migrations only', () => {
        expect(noted([only], packages('1.5.1', { only: '1.5.2' }))[1]).toEqual(['only', undefined, []]);
      });

      it('gives one warning for migrations and code together when both are yet to reach the upstream server', () => {
        expect(noted([both], packages('1.5.1', { both: '1.5.2' }), applied(15, 16))[1]).toEqual(['both', '1.5.2', ['UNDEPLOYED']]);
        expect(noted([both], packages('1.5.2', { both: '1.5.2' }), applied(15, 16))[1]).toEqual(['both', '1.5.2', ['UNDEPLOYED']]);
        expect(noted([both], packages('1.5.1', { both: '1.5.2' }), applied(15, 16, 17))[1]).toEqual(['both', '1.5.2', ['UNDEPLOYED']]);
      });

      it('does not warn about code while the version the upstream server runs is not known', () => {
        expect(noted([fix, both], packages(undefined, { fix: '1.5.2', both: '1.5.2' }), applied(15, 16))).toEqual([
          ['draft-1', undefined, []],
          ['fix', '1.5.2', []],
          ['both', '1.5.2', ['UNDEPLOYED']],
        ]);
      });

      it('says that the package version of a change could not be read, after any warning about its migrations', () => {
        expect(noted([fix, both], packages('1.5.1', { fix: null, both: null }), applied(15, 16))).toEqual([
          ['draft-1', undefined, []],
          ['fix', undefined, ['VERSION']],
          ['both', undefined, ['UNDEPLOYED', 'VERSION']],
        ]);
      });

      it('gives no version and no notice about one for a change whose version was not read, or with a driver that reads none', () => {
        expect(noted([fix], packages('1.5.1', {}))[1]).toEqual(['fix', undefined, []]);
        expect(noted([fix], undefined)[1]).toEqual(['fix', undefined, []]);
      });

      it('blocks every change while a change on the branch holds code the server does not run', () => {
        const present = summarise([change([], { id: 'present' }), change([15])], applied(15), true, packages('1.5.0', { present: '1.5.1' }));
        expect(arrive({ drafts: [], available: [fix] }, present, undefined).map(({ status }) => status)).toEqual(['BLOCKED_BY_DEPLOYMENT']);
      });
    });

    it('names the namespace of each level when the changes span more than one', () => {
      const prices = change([], { id: 'prices', migrations: [migration(3, 'prices')], changeTypes: ['MIGRATIONS'] });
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
  const NOTHING = { toPropose: false, toApprove: false, toMerge: false };

  it('is amber while a release is partially deployed, whatever is waiting', () => {
    expect(markerOf({ partial: true, awaiting: false }, { toPropose: true, toApprove: true, toMerge: false }, true)).toBe('amber');
    expect(markerOf({ partial: true, awaiting: true }, undefined, true)).toBe('amber');
  });

  it('is blue while something can be proposed or a proposal by someone else awaits approval', () => {
    expect(markerOf(CLEAR, { toPropose: true, toApprove: false, toMerge: false }, true)).toBe('blue');
    expect(markerOf(CLEAR, { toPropose: false, toApprove: true, toMerge: false }, true)).toBe('blue');
    expect(markerOf(undefined, { toPropose: true, toApprove: false, toMerge: false }, true)).toBe('blue');
  });

  it('is blue while an approved draft or release waits for the user to merge it, even while a release is awaiting deployment', () => {
    expect(markerOf(CLEAR, { toPropose: false, toApprove: false, toMerge: true }, true)).toBe('blue');
    expect(markerOf(CLEAR, { toPropose: false, toApprove: false, toMerge: true }, false)).toBe('blue');
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: false, toApprove: false, toMerge: true }, true)).toBe('blue');
    expect(markerOf({ partial: true, awaiting: false }, { toPropose: false, toApprove: false, toMerge: true }, true)).toBe('amber');
  });

  it('is absent when nothing is waiting for the user', () => {
    expect(markerOf(CLEAR, NOTHING, true)).toBeUndefined();
    expect(markerOf(CLEAR, undefined, true)).toBeUndefined();
    expect(markerOf(undefined, undefined, false)).toBeUndefined();
    expect(markerOf(CLEAR, { toPropose: true, toApprove: true, toMerge: false }, true, 'silent')).toBe('silent');
    expect(markerOf({ partial: true, awaiting: false }, undefined, true, 'failed')).toBe('failed');
  });

  it('is absent when the only thing outstanding is a release that is awaiting deployment', () => {
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: true, toApprove: false, toMerge: false }, true)).toBeUndefined();
  });

  it('is blue for a draft on a first server while a change there is awaiting deployment, because a draft is not blocked', () => {
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: true, toApprove: false, toMerge: false }, false)).toBe('blue');
  });

  it('is blue for a proposal to approve while a release is awaiting deployment', () => {
    expect(markerOf({ partial: false, awaiting: true }, { toPropose: false, toApprove: true, toMerge: false }, true)).toBe('blue');
  });
});
