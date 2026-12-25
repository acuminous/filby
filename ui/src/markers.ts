import { signal, useSignal } from '@preact/signals';
import { useEffect } from 'preact/hooks';

import { type Waiting, getApplied, getNewestChanges, getWaiting } from './api/releases';
import { type Marker, type Standing, markerOf, standingOf, summarise } from './releases';
import type { Server } from './types';

type Published = { standing: Standing | undefined; reading: number };

type Read = { scope: string; waiting: Waiting | undefined; standing: Standing | undefined };

const published = signal<Record<string, Published>>({});
let readings = 0;

export function publish(server: string, standing: Standing | undefined) {
  readings += 1;
  published.value = { ...published.value, [server]: { standing, reading: readings } };
}

export function withdraw(server: string) {
  const { [server]: _, ...rest } = published.value;
  published.value = rest;
}

export function useReleasesMarker(server: Server, user: string | null | undefined, onScreen: boolean): Marker | undefined {
  const read = useSignal<Read | undefined>(undefined);
  const page = onScreen ? published.value[server.id] : undefined;
  const scope = `${server.id}/${user}/${onScreen}`;
  const key = `${scope}/${page?.reading}`;
  const timings = server.driver ? server.releases : undefined;

  useEffect(() => {
    if (!timings || user === undefined || (onScreen && !page)) return;
    let current = true;
    const load = async () => {
      if (document.visibilityState === 'hidden') return;
      const [waiting, standing] = await Promise.all([user === null ? undefined : readWaiting(server.id), onScreen ? undefined : readStanding(server.id, timings.pageSize, timings.retryInterval)]);
      if (current) read.value = { scope, waiting, standing };
    };
    load();
    const timer = !onScreen && timings.refreshInterval ? setInterval(load, timings.refreshInterval) : undefined;
    return () => {
      current = false;
      clearInterval(timer);
    };
  }, [key]);

  const held = read.value?.scope === scope ? read.value : undefined;
  return markerOf(onScreen ? page?.standing : held?.standing, held?.waiting, server.upstream !== undefined);
}

async function readWaiting(server: string) {
  try {
    const answer = await getWaiting(server);
    return answer.ok ? answer.value : undefined;
  } catch {
    return undefined;
  }
}

async function readStanding(server: string, size: number, timeout: number) {
  try {
    const [changes, applied] = await Promise.all([getNewestChanges(server), getApplied(server, timeout)]);
    return changes.ok ? standingOf(summarise(changes.value.items, applied, changes.value.items.length < size)) : undefined;
  } catch {
    return undefined;
  }
}
