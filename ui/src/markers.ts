import { signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import { type Waiting, getApplied, getNewestChanges, getWaiting } from './api/releases';
import { renewStatus, useStatus } from './model';
import { type Marker, type Standing, markerOf, standingOf, summarise } from './releases';
import type { Server } from './types';

type Published = { standing: Standing | undefined; reading: number };

type Read = { scope: string; waiting: Waiting | undefined; standing: Standing | undefined };

const published = signal<Record<string, Published>>({});
const acted = signal(0);
let readings = 0;

export function nudge() {
  acted.value += 1;
}

export function publish(server: string, standing: Standing | undefined, asked = true) {
  const before = published.value[server];
  if (!asked && !before) return;
  if (asked) readings += 1;
  published.value = { ...published.value, [server]: { standing, reading: before && !asked ? before.reading : readings } };
}

export function withdraw(server: string) {
  const { [server]: _, ...rest } = published.value;
  published.value = rest;
}

export function useReleasesMarker(server: Server, user: string | null | undefined, onScreen: boolean): Marker | undefined {
  const read = useSignal<Read | undefined>(undefined);
  const page = onScreen ? published.value[server.id] : undefined;
  const scope = `${server.id}/${user}/${onScreen}`;
  const key = `${scope}/${page?.reading}/${acted.value}`;
  const timings = server.driver ? server.releases : undefined;

  useEffect(() => {
    if (!timings || user === undefined || (onScreen && !page)) return;
    let current = true;
    let missed = false;
    const load = async () => {
      missed = document.visibilityState === 'hidden';
      if (missed) return;
      const kept = read.value?.scope === scope ? read.value : undefined;
      const [waiting, standing] = await Promise.all([user === null ? undefined : readWaiting(server.id, kept?.waiting), onScreen ? undefined : readStanding(server.id, timings.pageSize, timings.retryInterval, kept?.standing)]);
      if (current) read.value = { scope, waiting, standing };
    };
    const shown = () => {
      if (missed) load();
    };
    load();
    const timer = !onScreen && timings.refreshInterval ? setInterval(load, timings.refreshInterval) : undefined;
    document.addEventListener('visibilitychange', shown);
    return () => {
      current = false;
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [key]);

  const held = read.value?.scope === scope ? read.value : undefined;
  return markerOf(onScreen ? page?.standing : held?.standing, held?.waiting, server.upstream !== undefined);
}

export function useHookStatus(server: Server) {
  const interval = server.driver ? server.releases?.refreshInterval : undefined;

  useEffect(() => {
    if (!interval) return;
    let missed = false;
    const load = () => {
      missed = document.visibilityState === 'hidden';
      if (!missed) renewStatus(server.id);
    };
    const shown = () => {
      if (missed) load();
    };
    const timer = setInterval(load, interval);
    document.addEventListener('visibilitychange', shown);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [server.id, interval]);

  return useStatus(server.id);
}

async function readWaiting(server: string, kept: Waiting | undefined) {
  try {
    const answer = await getWaiting(server);
    return answer.ok ? answer.value : undefined;
  } catch {
    return kept;
  }
}

async function readStanding(server: string, size: number, timeout: number, kept: Standing | undefined) {
  try {
    const [changes, applied] = await Promise.all([getNewestChanges(server), getApplied(server, timeout)]);
    return changes.ok ? standingOf(summarise(changes.value.items, applied, changes.value.items.length < size)) : undefined;
  } catch {
    return kept;
  }
}
