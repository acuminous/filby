import { describe, expect, it } from 'vitest';

import { type LoadOptions, type Loaded, Moved, type Progress, type RecordsPage, createQueue, loadSheet } from '../../src/workbook/load';
import type { Document } from '../../src/types';
import { CODE, emptySheet } from './fixtures';

type Asked = { changeSetId: number; after: string | undefined; size: number; signal: AbortSignal; answer: (page: RecordsPage) => void; fail: (err: Error) => void };

const FAILED = new Error('Server could not be reached');

function records(from: number, count: number): Document[] {
  return Array.from({ length: count }, (_, index) => ({ Code: `P${String(from + index).padStart(3, '0')}`, Season: 2026, Name: `Park ${from + index}` }));
}

function page(from: number, count: number, total?: number, next?: string): RecordsPage {
  return { records: records(from, count), total, next };
}

function harness(bases: (number | null)[], overrides: Partial<LoadOptions> = {}) {
  const asked: Asked[] = [];
  const progress: Progress[] = [];
  const opened: ReturnType<typeof emptySheet>[] = [];
  const controller = new AbortController();
  let baseReads = 0;
  const source = {
    base: async () => bases[Math.min(baseReads++, bases.length - 1)] ?? null,
    page: (changeSetId: number, after: string | undefined, size: number, signal: AbortSignal) => new Promise<RecordsPage>((answer, fail) => asked.push({ changeSetId, after, size, signal, answer, fail })),
  };
  const open = () => {
    const sheet = emptySheet();
    opened.push(sheet);
    return sheet;
  };
  const result = loadSheet({ source, limit: 100, pageSize: 1000, open, run: createQueue(), onProgress: (each) => progress.push(each), signal: controller.signal, ...overrides });
  const settled = result.then(
    (loaded): Loaded | Error => loaded,
    (err: Error) => err,
  );
  const request = async (after?: string, nth = 1) => {
    await expect.poll(() => asked.filter((each) => each.after === after).length).toBeGreaterThanOrEqual(nth);
    return asked.filter((each) => each.after === after)[nth - 1] as Asked;
  };
  return { asked, progress, opened, controller, settled, request, baseReads: () => baseReads };
}

function codes(loaded: Loaded | Error) {
  if (loaded instanceof Error || loaded.status !== 'loaded') throw new Error(`Not loaded: ${JSON.stringify(loaded)}`);
  return loaded.sheet.rows.map((row) => loaded.sheet.value(row, CODE));
}

describe('loadSheet', () => {
  it('asks for the first page at the size it was given, pinned to the change set in force', async () => {
    const { request, settled } = harness([7]);
    const first = await request();
    expect({ changeSetId: first.changeSetId, size: first.size }).toEqual({ changeSetId: 7, size: 1000 });
    first.answer(page(1, 3, 3));
    const loaded = await settled;
    expect(codes(loaded)).toEqual(['P001', 'P002', 'P003']);
    expect(loaded).toMatchObject({ status: 'loaded', base: 7 });
  });

  it('finishes the sheet only when every row has loaded', async () => {
    const { request, opened, settled } = harness([7]);
    const first = await request();
    expect(opened[0]?.loading).toBe(true);
    first.answer(page(1, 1, 1));
    await settled;
    expect(opened[0]?.loading).toBe(false);
  });

  it('asks for each later page after the key the page before gave, at the same size and change set', async () => {
    const { request, asked, settled } = harness([7]);
    (await request()).answer(page(1, 10, 35, 'P010'));
    (await request('P010')).answer(page(11, 10, undefined, 'P020'));
    (await request('P020')).answer(page(21, 10, undefined, 'P030'));
    (await request('P030')).answer(page(31, 5));
    expect(codes(await settled)).toEqual(records(1, 35).map(({ Code }) => Code));
    expect(asked.map(({ changeSetId, after, size }) => ({ changeSetId, after, size }))).toEqual([
      { changeSetId: 7, after: undefined, size: 1000 },
      { changeSetId: 7, after: 'P010', size: 1000 },
      { changeSetId: 7, after: 'P020', size: 1000 },
      { changeSetId: 7, after: 'P030', size: 1000 },
    ]);
  });

  it('asks for one page at a time', async () => {
    const { request, asked, settled } = harness([7]);
    (await request()).answer(page(1, 10, 30, 'P010'));
    const second = await request('P010');
    expect(asked).toHaveLength(2);
    second.answer(page(11, 10, undefined, 'P020'));
    (await request('P020')).answer(page(21, 10));
    expect(codes(await settled)).toHaveLength(30);
    expect(asked).toHaveLength(3);
  });

  it('shares its requests with another load that uses the same queue', async () => {
    const run = createQueue(1);
    const one = harness([7], { run });
    const first = await one.request();
    const two = harness([7], { run });
    await expect.poll(() => two.baseReads()).toBe(1);
    expect(two.asked).toEqual([]);
    first.answer(page(1, 10, 20, 'P010'));
    await two.request();
    expect(one.asked).toHaveLength(1);
  });

  it('reports the rows loaded so far and the total as pages arrive', async () => {
    const { request, progress, settled } = harness([7]);
    (await request()).answer(page(1, 10, 25, 'P010'));
    (await request('P010')).answer(page(11, 10, undefined, 'P020'));
    await expect.poll(() => progress.at(-1)).toEqual({ loaded: 20, total: 25 });
    (await request('P020')).answer(page(21, 5));
    await settled;
    expect(progress).toEqual([
      { loaded: 0, total: undefined },
      { loaded: 10, total: 25 },
      { loaded: 20, total: 25 },
      { loaded: 25, total: 25 },
    ]);
  });

  it('tries a failed page again', async () => {
    const { request, settled } = harness([7]);
    (await request()).answer(page(1, 10, 20, 'P010'));
    (await request('P010')).fail(FAILED);
    (await request('P010', 2)).fail(FAILED);
    (await request('P010', 3)).answer(page(11, 10));
    expect(codes(await settled)).toHaveLength(20);
  });

  it('tries a failed first page again', async () => {
    const { request, settled } = harness([7]);
    (await request()).fail(FAILED);
    (await request(undefined, 2)).answer(page(1, 2, 2));
    expect(codes(await settled)).toEqual(['P001', 'P002']);
  });

  it('gives up when a page fails three times', async () => {
    const { request, asked, opened, settled } = harness([7]);
    (await request()).answer(page(1, 10, 30, 'P010'));
    for (const nth of [1, 2, 3]) (await request('P010', nth)).fail(FAILED);
    expect(await settled).toBe(FAILED);
    expect(asked.filter(({ after }) => after === 'P010')).toHaveLength(3);
    expect(opened[0]?.loading).toBe(true);
  });

  it('gives up at once when a page fails in a way that will last', async () => {
    const { request, asked, settled } = harness([7], { lasting: (err) => err === FAILED });
    (await request()).answer(page(1, 10, 30, 'P010'));
    (await request('P010')).fail(FAILED);
    expect(await settled).toBe(FAILED);
    expect(asked.filter(({ after }) => after === 'P010')).toHaveLength(1);
  });

  it('does not open an entity with more rows than the limit, and asks for no more pages', async () => {
    const { request, asked, settled } = harness([7], { limit: 20 });
    (await request()).answer(page(1, 10, 21, 'P010'));
    expect(await settled).toEqual({ status: 'refused', total: 21 });
    expect(asked).toHaveLength(1);
  });

  it('opens an entity with exactly as many rows as the limit', async () => {
    const { request, settled } = harness([7], { limit: 20 });
    (await request()).answer(page(1, 10, 20, 'P010'));
    (await request('P010')).answer(page(11, 10));
    expect(codes(await settled)).toHaveLength(20);
  });

  it('opens an empty sheet without asking for a page when no change set is in force', async () => {
    const { asked, baseReads, settled } = harness([null]);
    const loaded = await settled;
    expect(loaded).toMatchObject({ status: 'loaded', base: null });
    expect(codes(loaded)).toEqual([]);
    expect(asked).toEqual([]);
    expect(baseReads()).toBe(2);
  });

  it('reads the change set in force again after the last page', async () => {
    const { request, baseReads, settled } = harness([7]);
    const first = await request();
    expect(baseReads()).toBe(1);
    first.answer(page(1, 1, 1));
    await settled;
    expect(baseReads()).toBe(2);
  });

  it('loads again into a new sheet when another change set is in force after the last page', async () => {
    const { request, opened, settled } = harness([7, 9, 9]);
    (await request()).answer(page(1, 2, 2));
    const again = await request(undefined, 2);
    expect(again.changeSetId).toBe(9);
    again.answer(page(5, 3, 3));
    const loaded = await settled;
    expect(codes(loaded)).toEqual(['P005', 'P006', 'P007']);
    expect(loaded).toMatchObject({ base: 9 });
    expect(opened).toHaveLength(2);
    expect(opened[0]?.loading).toBe(true);
  });

  it('loads again when the pages end with fewer rows than the first page counted', async () => {
    const { request, settled } = harness([7, 7, 7, 7]);
    (await request()).answer(page(1, 10, 30, 'P010'));
    (await request('P010')).answer(page(11, 10));
    (await request(undefined, 2)).answer(page(1, 4, 4));
    expect(codes(await settled)).toHaveLength(4);
  });

  it('loads again when the pages hold more rows than the first page counted, and asks for no more of them', async () => {
    const { request, asked, settled } = harness([7, 7, 7, 7]);
    (await request()).answer(page(1, 10, 15, 'P010'));
    (await request('P010')).answer(page(11, 10, undefined, 'P020'));
    (await request(undefined, 2)).answer(page(1, 4, 4));
    expect(codes(await settled)).toHaveLength(4);
    expect(asked.map(({ after }) => after)).toEqual([undefined, 'P010', undefined]);
  });

  it('gives up when the rows in force move on every one of three loads', async () => {
    const { request, settled } = harness([1, 2, 3, 4, 5, 6, 7]);
    for (const nth of [1, 2, 3]) (await request(undefined, nth)).answer(page(1, 1, 1));
    expect(await settled).toBeInstanceOf(Moved);
  });

  it('stops the page in flight and never finishes the sheet when it is aborted', async () => {
    const { request, controller, opened, settled } = harness([7]);
    (await request()).answer(page(1, 10, 30, 'P010'));
    const second = await request('P010');
    controller.abort();
    expect(second.signal.aborted).toBe(true);
    second.fail(FAILED);
    expect(await settled).toBeInstanceOf(Error);
    expect(opened[0]?.loading).toBe(true);
    expect(opened[0]?.size).toBe(10);
  });
});

describe('createQueue', () => {
  it('runs no more tasks at once than its limit, and starts the next as one ends', async () => {
    const run = createQueue(2);
    const ends: (() => void)[] = [];
    let running = 0;
    let most = 0;
    const task = () =>
      new Promise<void>((resolve) => {
        most = Math.max(most, ++running);
        ends.push(() => {
          running--;
          resolve();
        });
      });
    const all = Promise.all([run(task), run(task), run(task), run(task), run(task)]);
    for (let ended = 0; ended < 5; ended++) {
      await expect.poll(() => ends.length).toBeGreaterThan(ended);
      ends[ended]?.();
    }
    await all;
    expect(most).toBe(2);
  });

  it('frees its place when a task fails', async () => {
    const run = createQueue(1);
    await expect(run(() => Promise.reject(FAILED))).rejects.toBe(FAILED);
    await expect(run(async () => 'next')).resolves.toBe('next');
  });
});
