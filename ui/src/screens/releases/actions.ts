import type { Access } from '@filby/driver-interface';

import type { Arriving, Row } from '../../releases';

export type Verb = 'update' | 'propose' | 'approve' | 'merge' | 'withdraw';

export type Target = { draft: string } | { upTo: string } | { release: string };

export type Face = Verb | 'reject';

export type Action = { verb: Verb; face: Face; target: Target; carries: string[] };

const DRAFT = 'draft/';
const AVAILABLE = 'available/';

export function actionsOf(rows: Row[], { drafts, proposal }: Arriving, access: Access[], user: string): Map<string, Action[]> {
  const found = new Map<string, Action[]>();
  const offer = (row: Row, verb: Verb, target: Target, member: Access, hinted = true) => {
    if (hinted && access.includes(member)) found.set(row.key, [...(found.get(row.key) ?? []), { verb, face: verb === 'withdraw' && row.proposer !== undefined && row.proposer.id !== user ? 'reject' : verb, target, carries: carriedBy(rows, target).map(({ key }) => key) }]);
  };
  const newest = rows.find((row) => row.key.startsWith(AVAILABLE) && isOpen(row));
  for (const row of rows) {
    if (row.key.startsWith(DRAFT)) {
      const target = { draft: row.change.id };
      const hints = drafts.find(({ id }) => id === row.change.id)?.hints;
      const current = row.currency === undefined || row.currency === 'CURRENT';
      if (row.currency === 'BEHIND') offer(row, 'update', target, 'UPDATE_DRAFT');
      if (row.status === 'DRAFT' && row.currency !== 'OVERTAKEN') offer(row, 'propose', target, 'PROPOSE_DRAFT');
      if (row.status === 'PROPOSED' && current) offer(row, 'approve', target, 'APPROVE_DRAFT', hints?.mayApprove !== false);
      if (row.status === 'APPROVED' && current) offer(row, 'merge', target, 'MERGE_DRAFT', hints?.mayMerge !== false);
      if (isOpen(row)) offer(row, 'withdraw', target, 'WITHDRAW_DRAFT');
    } else if (row.key.startsWith(AVAILABLE) && row.status === 'AVAILABLE') {
      offer(row, 'propose', { upTo: row.change.id }, 'PROPOSE_RELEASE');
    } else if (row === newest && proposal) {
      offer(row, 'approve', { release: proposal.id }, 'APPROVE_RELEASE', proposal.hints?.mayApprove !== false);
      if (row.status === 'APPROVED') offer(row, 'merge', { release: proposal.id }, 'MERGE_RELEASE', proposal.hints?.mayMerge !== false);
      offer(row, 'withdraw', { release: proposal.id }, 'WITHDRAW_RELEASE');
    }
  }
  return found;
}

export function carriedBy(rows: Row[], target: Target): Row[] {
  if ('draft' in target) return rows.filter(({ key }) => key === `${DRAFT}${target.draft}`);
  const available = rows.filter(({ key }) => key.startsWith(AVAILABLE));
  if ('release' in target) return available.filter(isOpen);
  const chosen = available.findIndex(({ change }) => change.id === target.upTo);
  return chosen < 0 ? [] : available.slice(chosen).filter(({ status }) => status === 'AVAILABLE');
}

function isOpen({ status }: Row) {
  return status === 'PROPOSED' || status === 'APPROVED';
}
