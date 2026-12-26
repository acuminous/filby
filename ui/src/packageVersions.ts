import { getPackageVersions } from './api/releases';

export type Versions = ReadonlyMap<string, string | null>;

const READERS = 4;

export function unreadVersions(changes: string[], held: Versions) {
  return [...new Set(changes)].filter((id) => typeof held.get(id) !== 'string');
}

export function mergeVersions(held: Versions, read: Versions): Versions {
  return new Map([...held, ...[...read].filter(([id]) => typeof held.get(id) !== 'string')]);
}

export async function readPackageVersions(server: string, changes: string[], held: Versions, timeout: number, found?: (id: string, version: string | null) => void): Promise<Versions> {
  const wanted = unreadVersions(changes, held);
  const waiting = [...wanted];
  const read = new Map<string, string | null>();
  const reader = async () => {
    for (let id = waiting.shift(); id !== undefined; id = waiting.shift()) {
      const version = await readOne(server, id, timeout);
      read.set(id, version);
      found?.(id, version);
    }
  };
  await Promise.all(Array.from({ length: READERS }, reader));
  return new Map([...held, ...wanted.map((id): [string, string | null] => [id, read.get(id) ?? null])]);
}

async function readOne(server: string, change: string, timeout: number) {
  try {
    const answer = await getPackageVersions(server, [change], timeout);
    const version = answer.ok ? answer.value.items?.find(({ id }) => id === change)?.version : undefined;
    return typeof version === 'string' ? version : null;
  } catch {
    return null;
  }
}
