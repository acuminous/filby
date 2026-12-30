import { describe, expect, it } from 'vitest';

import { type LoadOptions, type Loaded, Moved, type Progress, type RecordsPage, createQueue, loadSheet } from '../../src/workbook/load';
import type { Document } from '../../src/types';
import { CODE, emptySheet } from './fixtures';

type Asked = { changeSetId: number; page: number; size: number; signal: AbortSignal; answer: (page: RecordsPage) => void; fail: (err: Error) => void };

const FAILED = new Error('Server could not be reached');

function records(from: number, count: number): Document[] {
  return Array.from({ length: count }, (_, index) => ({ Code: `P${String(from + index).padStart(3, '0')}`, Season: 2026, Name: `Park ${from + index}` }));
}

function harness(bases: (number | null)[], overrides: Partial<LoadOptions> = {}) {
  const asked: Asked[] = [];
  const progress: Progress[] = [];
  const opened: ReturnType<typeof emptySheet>[] = [];
  const controller = new AbortController();
  let baseReads = 0;
  const source = {
    base: async () => bases[Math.min(baseReads++, bases.length - 1)] ?? null,
    page: (changeSetId: number, page: number, size: number, signal: AbortSignal) => new Promise<RecordsPage>((answer, fail) => asked.push({ changeSetId, page, size, signal, answer, fail })),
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
  const request = async (page: number, nth = 1) => {
    await expect.poll(() => asked.filter((each) => each.page === page).length).toBeGreaterThanOrEqual(nth);
    return asked.filter((each) => each.page === page)[nth - 1] as Asked;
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
    const first = await request(1);
    expect({ changeSetId: first.changeSetId, size: first.size }).toEqual({ changeSetId: 7, size: 1000 });
    first.answer({ records: records(1, 3), total: 3 });
    const loaded = await settled;
    expect(codes(loaded)).toEqual(['P001', 'P002', 'P003']);
    expect(loaded).toMatchObject({ status: 'loaded', base: 7 });
  });

  it('finishes the sheet only when every row has loaded', async () => {
    const { request, opened, settled } = harness([7]);
    const first = await request(1);
    expect(opened[0]?.loading).toBe(true);
    first.answer({ records: records(1, 1), total: 1 });
    await settled;
    expect(opened[0]?.loading).toBe(false);
  });

  it('asks for every later page at the size the server gave the first, at the same change set', async () => {
    const { request, asked, settled } = harness([7]);
    (await request(1)).answer({ records: records(1, 10), total: 35 });
    for (const page of [2, 3, 4]) (await request(page)).answer({ records: records((page - 1) * 10 + 1, page === 4 ? 5 : 10), total: 35 });
    expect(codes(await settled)).toHaveLength(35);
    expect(asked.map(({ changeSetId, page, size }) => ({ changeSetId, page, size }))).toEqual([
      { changeSetId: 7, page: 1, size: 1000 },
      { changeSetId: 7, page: 2, size: 10 },
      { changeSetId: 7, page: 3, size: 10 },
      { changeSetId: 7, page: 4, size: 10 },
    ]);
  });

  it('keeps four requests in flight', async () => {
    const { request, asked, settled } = harness([7]);
    (await request(1)).answer({ records: records(1, 10), total: 80 });
    await request(5);
    expect(asked.map(({ page }) => page)).toEqual([1, 2, 3, 4, 5]);
    (await request(3)).answer({ records: records(21, 10), total: 80 });
    await request(6);
    expect(asked.map(({ page }) => page)).toEqual([1, 2, 3, 4, 5, 6]);
    for (const page of [2, 4, 5, 6, 7, 8]) (await request(page)).answer({ records: records((page - 1) * 10 + 1, 10), total: 80 });
    expect(codes(await settled)).toEqual(records(1, 80).map(({ Code }) => Code));
  });

  it('shares its four requests with another load that uses the same queue', async () => {
    const run = createQueue();
    const one = harness([7], { run });
    const two = harness([7], { run });
    (await one.request(1)).answer({ records: records(1, 10), total: 60 });
    await one.request(4);
    expect(one.asked.map(({ page }) => page)).toEqual([1, 2, 3, 4]);
    expect(two.asked.map(({ page }) => page)).toEqual([1]);
  });

  it('holds back a page that arrives before the one in front of it', async () => {
    const { request, opened, progress, settled } = harness([7]);
    (await request(1)).answer({ records: records(1, 10), total: 30 });
    (await request(3)).answer({ records: records(21, 10), total: 30 });
    await expect.poll(() => progress.at(-1)).toEqual({ loaded: 10, total: 30 });
    expect(opened[0]?.size).toBe(10);
    (await request(2)).answer({ records: records(11, 10), total: 30 });
    expect(codes(await settled)).toEqual(records(1, 30).map(({ Code }) => Code));
  });

  it('reports the rows loaded so far and the total as pages are placed', async () => {
    const { request, progress, settled } = harness([7]);
    (await request(1)).answer({ records: records(1, 10), total: 25 });
    (await request(2)).answer({ records: records(11, 10), total: 25 });
    await expect.poll(() => progress.at(-1)).toEqual({ loaded: 20, total: 25 });
    (await request(3)).answer({ records: records(21, 5), total: 25 });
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
    (await request(1)).answer({ records: records(1, 10), total: 20 });
    (await request(2)).fail(FAILED);
    (await request(2, 2)).fail(FAILED);
    (await request(2, 3)).answer({ records: records(11, 10), total: 20 });
    expect(codes(await settled)).toHaveLength(20);
  });

  it('tries a failed first page again', async () => {
    const { request, settled } = harness([7]);
    (await request(1)).fail(FAILED);
    (await request(1, 2)).answer({ records: records(1, 2), total: 2 });
    expect(codes(await settled)).toEqual(['P001', 'P002']);
  });

  it('gives up when a page fails three times, and stops the pages still in flight', async () => {
    const { request, asked, opened, settled } = harness([7]);
    (await request(1)).answer({ records: records(1, 10), total: 30 });
    const third = await request(3);
    for (const nth of [1, 2, 3]) (await request(2, nth)).fail(FAILED);
    expect(await settled).toBe(FAILED);
    expect(third.signal.aborted).toBe(true);
    expect(asked.filter(({ page }) => page === 2)).toHaveLength(3);
    expect(opened[0]?.loading).toBe(true);
  });

  it('does not open an entity with more rows than the limit, and asks for no more pages', async () => {
    const { request, asked, settled } = harness([7], { limit: 20 });
    (await request(1)).answer({ records: records(1, 10), total: 21 });
    expect(await settled).toEqual({ status: 'refused', total: 21 });
    expect(asked).toHaveLength(1);
  });

  it('opens an entity with exactly as many rows as the limit', async () => {
    const { request, settled } = harness([7], { limit: 20 });
    (await request(1)).answer({ records: records(1, 10), total: 20 });
    (await request(2)).answer({ records: records(11, 10), total: 20 });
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
    const first = await request(1);
    expect(baseReads()).toBe(1);
    first.answer({ records: records(1, 1), total: 1 });
    await settled;
    expect(baseReads()).toBe(2);
  });

  it('loads again into a new sheet when another change set is in force after the last page', async () => {
    const { request, opened, settled } = harness([7, 9, 9]);
    (await request(1)).answer({ records: records(1, 2), total: 2 });
    const again = await request(1, 2);
    expect(again.changeSetId).toBe(9);
    again.answer({ records: records(5, 3), total: 3 });
    const loaded = await settled;
    expect(codes(loaded)).toEqual(['P005', 'P006', 'P007']);
    expect(loaded).toMatchObject({ base: 9 });
    expect(opened).toHaveLength(2);
    expect(opened[0]?.loading).toBe(true);
  });

  it('loads again when a later page reports a different total, and stops the pages still in flight', async () => {
    const { request, settled } = harness([7, 7, 7, 7]);
    (await request(1)).answer({ records: records(1, 10), total: 30 });
    const third = await request(3);
    (await request(2)).answer({ records: records(11, 10), total: 31 });
    const again = await request(1, 2);
    expect(third.signal.aborted).toBe(true);
    again.answer({ records: records(1, 4), total: 4 });
    expect(codes(await settled)).toHaveLength(4);
  });

  it('gives up when the rows in force move on every one of three loads', async () => {
    const { request, settled } = harness([1, 2, 3, 4, 5, 6, 7]);
    for (const nth of [1, 2, 3]) (await request(1, nth)).answer({ records: records(1, 1), total: 1 });
    expect(await settled).toBeInstanceOf(Moved);
  });

  it('stops the pages in flight and never finishes the sheet when it is aborted', async () => {
    const { request, controller, opened, settled } = harness([7]);
    (await request(1)).answer({ records: records(1, 10), total: 30 });
    const second = await request(2);
    controller.abort();
    expect(second.signal.aborted).toBe(true);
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
