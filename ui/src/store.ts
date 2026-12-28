import { signal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import { type Resource, toApiError } from './hooks';

export type Shared<T> = { key: (scope: string) => string; get: (scope: string) => Promise<T>; load: (scope: string) => Promise<T> };

const promises = new Map<string, Promise<unknown>>();
const resources = signal<Record<string, Resource<unknown>>>({});
const epochs = signal<Record<string, number>>({});
const failures = signal<Record<string, boolean>>({});
const marks = new Map<string, string>();

export function shared<T>(name: string, load: (scope: string) => Promise<T>): Shared<T> {
  const key = (scope: string) => `${scope}/${name}`;
  return { key, get: (scope) => share(key(scope), () => load(scope)), load };
}

export function renew<T>(source: Shared<T>, scope: string) {
  const key = source.key(scope);
  const before = promises.get(key);
  const promise = source.load(scope);
  return promise.then(
    (data) => {
      if (promises.get(key) !== before || !(key in resources.value)) return;
      promises.set(key, promise);
      put(key, { status: 'ready', data });
      fail(key, false);
    },
    () => {
      if (promises.get(key) === before) fail(key, true);
    },
  );
}

export function failed<T>(source: Shared<T>, scope: string) {
  return failures.value[source.key(scope)] === true;
}

export function mark(scope: string, value: string, kept: Shared<unknown>[] = []) {
  const before = marks.get(scope);
  marks.set(scope, value);
  if (before === undefined || before === value) return;
  const held = kept.map((source) => source.key(scope));
  for (const key of [...promises.keys()]) if (key.startsWith(`${scope}/`) && !held.includes(key)) promises.delete(key);
  epochs.value = { ...epochs.value, [scope]: (epochs.value[scope] ?? 0) + 1 };
}

export function revisit<T>(source: Shared<T>, scope: string) {
  return resources.value[source.key(scope)]?.status === 'ready' ? renew(source, scope) : source.get(scope).then(
    () => {},
    () => {},
  );
}

export function useShared<T>(source: Shared<T>, scope: string): Resource<T> {
  const epoch = epochs.value[scope];
  useEffect(() => {
    source.get(scope).catch(() => {});
  }, [source, scope, epoch]);
  return (resources.value[source.key(scope)] ?? { status: 'loading' }) as Resource<T>;
}

export function reset() {
  promises.clear();
  marks.clear();
  resources.value = {};
  epochs.value = {};
  failures.value = {};
}

function share<T>(key: string, load: () => Promise<T>): Promise<T> {
  const started = promises.get(key) as Promise<T> | undefined;
  if (started) return started;
  const promise = load();
  const current = () => promises.get(key) === promise;
  promises.set(key, promise);
  if (resources.value[key]?.status !== 'ready') put(key, { status: 'loading' });
  promise.then(
    (data) => {
      if (!current()) return;
      put(key, { status: 'ready', data });
      fail(key, false);
    },
    (err) => {
      if (!current()) return;
      promises.delete(key);
      put(key, { status: 'error', error: toApiError(err) });
    },
  );
  return promise;
}

function fail(key: string, value: boolean) {
  if ((failures.value[key] === true) !== value) failures.value = { ...failures.value, [key]: value };
}

function put(key: string, resource: Resource<unknown>) {
  resources.value = { ...resources.value, [key]: resource };
}
