import type { HookStatus, PendingNotification, Polling, Reference, Status } from './types';

export type Trouble = 'gave-up' | 'error' | 'failing' | 'overdue';

export type HookState = Trouble | 'scheduled' | 'idle';

export type HookReport = { state: HookState; lastAttempt: string | null; notification: PendingNotification | undefined; subscribers: number | undefined; maxAttempts: number | undefined };

export type Reading = Pick<Status, 'polling' | 'readAt'>;

const WORST_FIRST: HookState[] = ['gave-up', 'error', 'failing', 'overdue', 'scheduled', 'idle'];
const LOGGED: HookState[] = ['gave-up', 'error', 'failing'];
const LATE = 120_000;

export function report(status: HookStatus | undefined, reading: Reading): HookReport {
  const deliveries = status?.deliveries ?? [];
  const attempts = deliveries
    .flatMap(({ lastDelivered, pending }) => [lastDelivered, ...pending.map(({ lastAttempted }) => lastAttempted)])
    .flatMap((attempted) => (attempted ? [attempted] : []))
    .sort((a, b) => Date.parse(a) - Date.parse(b));
  const [notification] = deliveries.flatMap(({ pending }) => pending).sort((a, b) => severity(a, reading) - severity(b, reading) || Date.parse(a.scheduledFor) - Date.parse(b.scheduledFor));
  return { state: notification ? stateOf(notification, reading) : 'idle', lastAttempt: attempts.at(-1) ?? null, notification, subscribers: status?.subscribers, maxAttempts: status?.maxAttempts };
}

export function forProjection(status: HookStatus | undefined, { name, version }: Reference): HookStatus | undefined {
  return status && { ...status, deliveries: status.deliveries.filter(({ projection }) => projection.name === name && projection.version === version) };
}

export function troubled(state: HookState): state is Trouble {
  return state !== 'scheduled' && state !== 'idle';
}

export function logged(state: HookState) {
  return LOGGED.includes(state);
}

export function worst(states: HookState[]): Trouble | undefined {
  return WORST_FIRST.filter(troubled).find((state) => states.includes(state));
}

export function worstOf({ hooks, ...reading }: Status) {
  return worst(hooks.map((hook) => report(hook, reading).state));
}

export function worstFirst<T extends { state: HookState }>(rows: T[]) {
  const rank = ({ state }: T) => (troubled(state) ? WORST_FIRST.indexOf(state) : WORST_FIRST.length);
  return [...rows].sort((a, b) => rank(a) - rank(b));
}

// Filby counts an attempt when it starts, so a claimed notification has failed one time fewer than its attempts.
function stateOf({ status, scheduledFor, attempts, exhausted }: PendingNotification, { polling, readAt }: Reading): HookState {
  if (exhausted) return 'gave-up';
  if (attempts - (status === 'CLAIMED' ? 1 : 0) > 0) return 'failing';
  if (status === 'CLAIMED') return 'scheduled';
  const due = Date.parse(scheduledFor);
  if (missed(due, polling)) return 'error';
  return readAt - due > LATE ? 'overdue' : 'scheduled';
}

function missed(due: number, { started, failuresSinceLastSuccess, lastError }: Polling) {
  return started && failuresSinceLastSuccess > 0 && lastError !== null && due <= Date.parse(lastError.at);
}

function severity(notification: PendingNotification, reading: Reading) {
  return WORST_FIRST.indexOf(stateOf(notification, reading));
}
