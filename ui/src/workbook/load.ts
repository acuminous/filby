import type { Document } from '../types';
import type { Sheet } from './sheet';

export const IN_FLIGHT = 4;
export const ATTEMPTS = 3;
export const LOADS = 3;

export type RecordsPage = { records: Document[]; total: number };

export type Source = {
  base: (signal: AbortSignal) => Promise<number | null>;
  page: (changeSetId: number, page: number, size: number, signal: AbortSignal) => Promise<RecordsPage>;
};

export type Run = <T>(task: () => Promise<T>) => Promise<T>;

export type Progress = { loaded: number; total: number | undefined };

export type Loaded = { status: 'loaded'; sheet: Sheet; base: number | null } | { status: 'refused'; total: number };

export type LoadOptions = { source: Source; limit: number; pageSize: number; open: () => Sheet; run: Run; onProgress: (progress: Progress) => void; signal: AbortSignal };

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

async function loadOnce({ source, limit, pageSize, open, run, onProgress, signal }: LoadOptions): Promise<Loaded | 'moved'> {
  onProgress({ loaded: 0, total: undefined });
  const base = await source.base(signal);
  const sheet = open();
  if (base !== null) {
    const rows = await loadRows({ source, base, limit, pageSize, sheet, run, onProgress, signal });
    if (rows !== 'loaded') return rows;
  }
  if ((await source.base(signal)) !== base) return 'moved';
  sheet.finish();
  return { status: 'loaded', sheet, base };
}

type RowsOptions = Pick<LoadOptions, 'source' | 'limit' | 'pageSize' | 'run' | 'onProgress' | 'signal'> & { base: number; sheet: Sheet };

async function loadRows({ source, base, limit, pageSize, sheet, run, onProgress, signal }: RowsOptions): Promise<'loaded' | 'moved' | { status: 'refused'; total: number }> {
  const stopped = new AbortController();
  const stop = () => stopped.abort();
  signal.addEventListener('abort', stop);
  try {
    const read = (page: number, size: number) => run(() => tried(() => source.page(base, page, size, stopped.signal), stopped.signal));
    const first = await read(1, pageSize);
    const { total } = first;
    if (total > limit) return { status: 'refused', total };
    const size = first.records.length;
    const held = new Map<number, Document[]>([[1, first.records]]);
    let next = 1;
    let moved = false;
    const place = () => {
      for (let records = held.get(next); records; records = held.get(next)) {
        sheet.append(records);
        held.delete(next++);
      }
      onProgress({ loaded: sheet.size, total });
    };
    place();
    const pages = size > 0 && size < total ? Math.ceil(total / size) : 1;
    const rest = Array.from({ length: pages - 1 }, async (_, index) => {
      const page = await read(index + 2, size);
      if (page.total !== total) {
        moved = true;
        stop();
        return;
      }
      held.set(index + 2, page.records);
      place();
    });
    const halted = new Promise<void>((resolve) => stopped.signal.addEventListener('abort', () => resolve()));
    await Promise.race([Promise.all(rest), halted]).catch((err) => {
      stop();
      if (!moved) throw err;
    });
    signal.throwIfAborted();
    return moved || sheet.size !== total ? 'moved' : 'loaded';
  } finally {
    signal.removeEventListener('abort', stop);
  }
}

async function tried<T>(read: () => Promise<T>, signal: AbortSignal): Promise<T> {
  for (let attempt = 1; ; attempt++) {
    signal.throwIfAborted();
    try {
      return await read();
    } catch (err) {
      if (signal.aborted || attempt === ATTEMPTS) throw err;
    }
  }
}
