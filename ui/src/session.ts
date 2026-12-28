import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import { type Capabilities, type User, getCapabilities, getUser } from './api/drivers';
import type { ApiError } from './api/http';
import { toApiError } from './hooks';
import type { Server } from './types';

export type DriverState = { status: 'loading' } | { status: 'error'; error: ApiError } | { status: 'ready'; capabilities: Capabilities; user: User | null };

export type DriverSession = { id: string; state: DriverState };

const states = signal<Record<string, DriverState>>({});
const requested = signal<string | undefined>(undefined);
const closed = signal(false);
const started = new Set<string>();

export function useDrivers(servers: Server[], page = ''): DriverSession[] {
  const ids = [...new Set(servers.flatMap(({ driver }) => (driver ? [driver] : [])))];
  useEffect(() => {
    for (const id of ids) load(id);
  }, [ids.join(' '), page]);
  return ids.map((id) => ({ id, state: states.value[id] ?? { status: 'loading' } }));
}

export function setUser(id: string, user: User | null) {
  const state = states.value[id];
  if (state?.status === 'ready') put(id, { ...state, user });
  if (!user) closed.value = false;
}

export function closeSignIn() {
  closed.value = true;
}

export function openSignIn() {
  closed.value = false;
}

export function signInClosed() {
  return closed.value;
}

export function userOf(id: string | undefined): User | null | undefined {
  const state = id === undefined ? undefined : states.value[id];
  return state?.status === 'ready' ? state.user : undefined;
}

export function requestSignIn(id: string) {
  closed.value = false;
  requested.value = id;
}

export function signInRequested(id: string) {
  return requested.value === id;
}

export function clearSignInRequest() {
  requested.value = undefined;
}

export function reset() {
  started.clear();
  states.value = {};
  requested.value = undefined;
  closed.value = false;
}

function load(id: string) {
  if (started.has(id)) return;
  started.add(id);
  const current = () => started.has(id);
  Promise.all([getCapabilities(id), getUser(id)]).then(
    ([capabilities, user]) => {
      if (current()) put(id, { status: 'ready', capabilities, user });
    },
    (err) => {
      if (!current()) return;
      started.delete(id);
      put(id, { status: 'error', error: toApiError(err) });
    },
  );
}

function put(id: string, state: DriverState) {
  states.value = { ...states.value, [id]: state };
}
