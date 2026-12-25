import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import { type Waiting, getApplied, getNewestChanges, getVersions, getWaiting } from './api/releases';
import { renewStatus, useStatus } from './model';
import { type Versions, readPackageVersions } from './packageVersions';
import { type Marker, type Standing, markerOf, standingOf, summarise } from './releases';
import type { ReleaseTimings, Server } from './types';
import { lowestVersion } from './versions';

type Published = { standing: Standing | undefined; reading: number };

type Read = { scope: string; waiting: Waiting | undefined; standing: Standing | undefined };

type Known = { scope: string; versions: Versions };

const published = signal<Record<string, Published>>({});
let readings = 0;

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

export function useReleasesMarker(server: Server, user: string | null | undefined, onScreen: boolean, versioned: boolean): Marker | undefined {
  const read = useSignal<Read | undefined>(undefined);
  const known = useRef<Known | undefined>(undefined);
  const page = onScreen ? published.value[server.id] : undefined;
  const scope = `${server.id}/${user}/${onScreen}/${versioned}`;
  const key = `${scope}/${page?.reading}`;
  const timings = server.driver ? server.releases : undefined;

  useEffect(() => {
    if (!timings || user === undefined || (onScreen && !page)) return;
    let current = true;
    let missed = false;
    const load = async () => {
      missed = document.visibilityState === 'hidden';
      if (missed) return;
      const kept = read.value?.scope === scope ? read.value : undefined;
      const [waiting, standing] = await Promise.all([user === null ? undefined : readWaiting(server.id, kept?.waiting), onScreen ? undefined : readStanding(server.id, timings, kept?.standing, versioned ? known : undefined, scope)]);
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

async function readStanding(server: string, { pageSize, retryInterval }: ReleaseTimings, kept: Standing | undefined, known: { current: Known | undefined } | undefined, scope: string) {
  try {
    const [changes, applied, running] = await Promise.all([getNewestChanges(server), getApplied(server, retryInterval), known && getVersions(server, retryInterval).catch(() => undefined)]);
    if (!changes.ok) return undefined;
    const { items } = changes.value;
    if (!known) return standingOf(summarise(items, applied, items.length < pageSize));
    const held = known.current?.scope === scope ? known.current.versions : new Map<string, string | null>();
    const versions = await readPackageVersions(
      server,
      items.map(({ id }) => id),
      held,
      pageSize,
    );
    known.current = { scope, versions };
    return standingOf(summarise(items, applied, items.length < pageSize, { versions, running: lowestVersion(running ?? []) }));
  } catch {
    return kept;
  }
}
