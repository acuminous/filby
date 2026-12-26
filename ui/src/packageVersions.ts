import { getPackageVersions } from './api/releases';

export type Versions = ReadonlyMap<string, string | null>;

export function unreadVersions(changes: string[], held: Versions) {
  return [...new Set(changes)].filter((id) => typeof held.get(id) !== 'string');
}

export function mergeVersions(held: Versions, read: Versions): Versions {
  return new Map([...held, ...[...read].filter(([id]) => typeof held.get(id) !== 'string')]);
}

export async function readPackageVersions(server: string, changes: string[], held: Versions, size: number, timeout: number): Promise<Versions> {
  const wanted = unreadVersions(changes, held);
  const blocks = Array.from({ length: Math.ceil(wanted.length / size) }, (_, index) => wanted.slice(index * size, (index + 1) * size));
  const read = await Promise.all(blocks.map((block) => readBlock(server, block, timeout)));
  return new Map([...held, ...read.flat()]);
}

async function readBlock(server: string, block: string[], timeout: number): Promise<[string, string | null][]> {
  const found = new Map<string, unknown>();
  try {
    const answer = await getPackageVersions(server, block, timeout);
    for (const { id, version } of (answer.ok && answer.value.items) || []) found.set(id, version);
  } catch {}
  return block.map((id) => {
    const version = found.get(id);
    return [id, typeof version === 'string' ? version : null];
  });
}
