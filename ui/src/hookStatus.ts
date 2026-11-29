import type { HookStatus, PendingNotification, Reference } from './types';

export type HookState = 'gave-up' | 'failing' | 'scheduled' | 'idle';

export type HookReport = { state: HookState; lastSuccess: string | null; notification: PendingNotification | undefined; subscribers: number | undefined };

const WORST_FIRST: HookState[] = ['gave-up', 'failing', 'scheduled', 'idle'];

export function report(status: HookStatus | undefined): HookReport {
  const deliveries = status?.deliveries ?? [];
  const successes = deliveries.flatMap(({ lastDelivered }) => (lastDelivered ? [lastDelivered] : [])).sort((a, b) => Date.parse(a) - Date.parse(b));
  const notification = deliveries.flatMap(({ pending }) => pending).reduce<PendingNotification | undefined>((worst, candidate) => (worst && severity(worst) <= severity(candidate) ? worst : candidate), undefined);
  return { state: notification ? stateOf(notification) : 'idle', lastSuccess: successes.at(-1) ?? null, notification, subscribers: status?.subscribers };
}

export function forProjection(status: HookStatus | undefined, { name, version }: Reference): HookStatus | undefined {
  return status && { ...status, deliveries: status.deliveries.filter(({ projection }) => projection.name === name && projection.version === version) };
}

export function troubled(state: HookState) {
  return state === 'gave-up' || state === 'failing';
}

export function inTrouble(statuses: HookStatus[]) {
  return statuses.some((status) => troubled(report(status).state));
}

export function worstFirst<T extends { state: HookState }>(rows: T[]) {
  const rank = ({ state }: T) => (troubled(state) ? WORST_FIRST.indexOf(state) : WORST_FIRST.length);
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

// Filby counts an attempt when it starts, so a claimed notification has failed one time fewer than its attempts.
function stateOf({ status, attempts, exhausted }: PendingNotification): HookState {
  if (exhausted) return 'gave-up';
  return attempts - (status === 'CLAIMED' ? 1 : 0) > 0 ? 'failing' : 'scheduled';
}

function severity(notification: PendingNotification) {
  return WORST_FIRST.indexOf(stateOf(notification));
}
