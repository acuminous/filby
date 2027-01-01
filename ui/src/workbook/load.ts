import type { Document } from '../types';
import type { Sheet } from './sheet';

export const IN_FLIGHT = 4;
export const ATTEMPTS = 3;
export const LOADS = 3;

export type RecordsPage = { records: Document[]; total: number | undefined; next: string | undefined };

export type Source = {
  base: (signal: AbortSignal) => Promise<number | null>;
  page: (changeSetId: number, after: string | undefined, size: number, signal: AbortSignal) => Promise<RecordsPage>;
};

export type Run = <T>(task: () => Promise<T>) => Promise<T>;

export type Progress = { loaded: number; total: number | undefined };

export type Loaded = { status: 'loaded'; sheet: Sheet; base: number | null } | { status: 'refused'; total: number };

export type LoadOptions = { source: Source; limit: number; pageSize: number; open: () => Sheet; run: Run; onProgress: (progress: Progress) => void; signal: AbortSignal; lasting?: (err: unknown) => boolean };

export class Moved extends Error {
  constructor() {
    super('The rows in force changed on every attempt to load them');
  }
}

export function createQueue(limit = IN_FLIGHT): Run {
  const waiting: (() => void)[] = [];
  let running = 0;
  const leave = () => {
    const next = waiting.shift();
    if (next) next();
    else running--;
  };
  return async (task) => {
    if (running >= limit) await new Promise<void>((resolve) => waiting.push(resolve));
    else running++;
    try {
      return await task();
    } finally {
      leave();
    }
  };
}

export async function loadSheet(options: LoadOptions): Promise<Loaded> {
  for (let load = 0; load < LOADS; load++) {
    const loaded = await loadOnce(options);
    if (loaded !== 'moved') return loaded;
  }
  throw new Moved();
}

async function loadOnce({ source, limit, pageSize, open, run, onProgress, signal, lasting }: LoadOptions): Promise<Loaded | 'moved'> {
  onProgress({ loaded: 0, total: undefined });
  const base = await source.base(signal);
  const sheet = open();
  if (base !== null) {
    const rows = await loadRows({ source, base, limit, pageSize, sheet, run, onProgress, signal, lasting });
    if (rows !== 'loaded') return rows;
  }
  if ((await source.base(signal)) !== base) return 'moved';
  sheet.finish();
  return { status: 'loaded', sheet, base };
}

type RowsOptions = Pick<LoadOptions, 'source' | 'limit' | 'pageSize' | 'run' | 'onProgress' | 'signal' | 'lasting'> & { base: number; sheet: Sheet };

async function loadRows({ source, base, limit, pageSize, sheet, run, onProgress, signal, lasting = () => false }: RowsOptions): Promise<'loaded' | 'moved' | { status: 'refused'; total: number }> {
  const read = (after: string | undefined) => run(() => tried(() => source.page(base, after, pageSize, signal), signal, lasting));
  const first = await read(undefined);
  const total = first.total ?? first.records.length;
  if (total > limit) return { status: 'refused', total };
  for (let page = first; ; page = await read(page.next)) {
    sheet.append(page.records);
    onProgress({ loaded: sheet.size, total });
    if (page.next === undefined || sheet.size > total) break;
  }
  signal.throwIfAborted();
  return sheet.size === total ? 'loaded' : 'moved';
}

async function tried<T>(read: () => Promise<T>, signal: AbortSignal, lasting: (err: unknown) => boolean): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await read();
    } catch (err) {
      if (signal.aborted || attempt === ATTEMPTS || lasting(err)) throw err;
    }
  }
}
