import { signal, useSignal } from '@preact/signals';
import { useEffect, useRef } from 'preact/hooks';

import { type Change, type Waiting, getApplied, getNewestChanges, getUnlinked, getVersions, getWaiting } from './api/releases';
import { noteApplied, renewStatus, statusFailed, useStatus } from './model';
import { type Versions, mergeVersions, readPackageVersions } from './packageVersions';
import { type Applied, type Marker, type Standing, type Unanswered, markerOf, standingOf, summarise } from './releases';
import type { ReleaseTimings, Server } from './types';
import { lowestVersion } from './versions';

const TICK = 1000;

type Published = { standing: Standing | undefined; reading: number; unanswered: Unanswered | undefined; unlinked: boolean };

type Read = { scope: string; waiting: Waiting | undefined; standing: Standing | undefined; unanswered?: Unanswered; unlinked: boolean };

type Known = { scope: string; versions: Versions; running: string | undefined };

type Branch = { changes: Change[]; applied: Applied[]; ended: boolean };

type Unread = 'failed' | 'silent';

const published = signal<Record<string, Published>>({});
const acted = signal(0);
let readings = 0;

export function nudge() {
  acted.value += 1;
}

export function publish(server: string, standing: Standing | undefined, asked = true, unanswered?: Unanswered, unlinked = false) {
  const before = published.value[server];
  if (!asked && !before) return;
  if (asked) readings += 1;
  published.value = { ...published.value, [server]: { standing, unanswered, unlinked, reading: before && !asked ? before.reading : readings } };
}

export function withdraw(server: string) {
  const { [server]: _, ...rest } = published.value;
  published.value = rest;
}

export function useReleasesMarker(server: Server, user: string | null | undefined, onScreen: boolean): Marker | undefined {
  const read = useSignal<Read | undefined>(undefined);
  const known = useRef<Known | undefined>(undefined);
  const silentSince = useRef<number | undefined>(undefined);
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
      const [waiting, branch, unlinked] = await Promise.all([user === null ? undefined : readWaiting(server.id, kept?.waiting), onScreen ? undefined : readBranch(server.id, timings), onScreen || server.upstream === undefined ? false : readUnlinked(server.id, kept?.unlinked ?? false)]);
      if (branch === 'failed' || branch === 'silent' || !branch) {
        silentSince.current = branch ? (silentSince.current ?? Date.now()) : undefined;
        const unanswered = silentSince.current === undefined ? undefined : Date.now() - silentSince.current >= timings.retryTimeout ? 'failed' : 'silent';
        if (current) read.value = { scope, waiting, standing: branch ? kept?.standing : undefined, unanswered, unlinked };
        return;
      }
      silentSince.current = undefined;
      const held = (): Known => (known.current?.scope === scope ? known.current : { scope, versions: new Map(), running: undefined });
      const running = await readRunning(server.id, timings.retryInterval, held().running);
      known.current = { ...held(), running };
      const standing = () => standingOf(summarise(branch.changes, branch.applied, branch.ended, { versions: held().versions, running }));
      if (current) read.value = { scope, waiting, standing: standing(), unlinked };
      const versions = await readPackageVersions(
        server.id,
        branch.changes.map(({ id }) => id),
        held().versions,
        timings.retryInterval,
      );
      known.current = { ...held(), versions: mergeVersions(held().versions, versions) };
      if (current && read.value?.scope === scope) read.value = { ...read.value, standing: standing() };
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
  return markerOf(onScreen ? page?.standing : held?.standing, held?.waiting, server.upstream !== undefined, onScreen ? page?.unanswered : held?.unanswered, onScreen ? page?.unlinked : held?.unlinked);
}

const dues = signal<Record<string, number>>({});

export function useHookStatus(server: Server) {
  const interval = server.hooks?.refreshInterval;
  const status = useStatus(server.id);
  const readAt = status.status === 'ready' ? status.data.readAt : undefined;
  const tried = useSignal(0);

  useEffect(() => {
    if (!interval || readAt === undefined) return;
    const due = Math.max(readAt, tried.value) + interval;
    dues.value = { ...dues.value, [server.id]: due };
    let missed = false;
    const load = () => {
      if (Date.now() < due) return;
      missed = document.visibilityState === 'hidden';
      if (missed) return;
      tried.value = Date.now();
      renewStatus(server.id);
    };
    const shown = () => {
      if (missed) load();
    };
    const timer = setInterval(load, TICK);
    document.addEventListener('visibilitychange', shown);
    return () => {
      clearInterval(timer);
      document.removeEventListener('visibilitychange', shown);
    };
  }, [server.id, interval, readAt, tried.value]);

  return status;
}

export function useStatusRefresh(server: Server) {
  const busy = useSignal(false);
  const now = useSignal(Date.now());
  const due = server.hooks?.refreshInterval ? dues.value[server.id] : undefined;

  useEffect(() => {
    if (due === undefined) return;
    now.value = Date.now();
    const timer = setInterval(() => {
      now.value = Date.now();
    }, TICK);
    return () => clearInterval(timer);
  }, [due]);

  const refresh = () => {
    busy.value = true;
    renewStatus(server.id).finally(() => {
      busy.value = false;
    });
  };
  return { busy: busy.value, failed: statusFailed(server.id), seconds: due === undefined ? undefined : Math.max(0, Math.ceil((due - now.value) / TICK)), refresh };
}

async function readWaiting(server: string, kept: Waiting | undefined) {
  try {
    const answer = await getWaiting(server);
    return answer.ok ? answer.value : undefined;
  } catch {
    return kept;
  }
}

async function readUnlinked(server: string, kept: boolean) {
  try {
    const answer = await getUnlinked(server);
    return answer.ok && answer.value.unlinked !== undefined;
  } catch {
    return kept;
  }
}

async function readBranch(server: string, { retryInterval }: ReleaseTimings): Promise<Branch | Unread | undefined> {
  try {
    const [changes, applied] = await Promise.all([getNewestChanges(server), getApplied(server, retryInterval).catch(() => undefined)]);
    if (!applied) return 'silent';
    noteApplied(server, applied);
    return changes.ok ? { changes: changes.value.items, applied, ended: !changes.value.more } : undefined;
  } catch {
    return 'failed';
  }
}

async function readRunning(server: string, timeout: number, kept: string | undefined) {
  try {
    return lowestVersion((await getVersions(server, timeout)) ?? []);
  } catch {
    return kept;
  }
}
