import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

import { PATIENCE, createFinder } from '../../../src/workbook/grid/finder';
import type { Answered, Asked } from '../../../src/workbook/grid/findingWork';
import { NAME, TAGS, loadedSheet } from '../fixtures';

const PARKS = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Tags: ['sea', 'cliff'] },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands' },
];
const pattern = (text: string) => ({ text, columns: [NAME, TAGS], matchCase: true, kind: 'regex' as const });
const SANDS = { kind: 'found', found: { codes: [9], width: 8 }, veiled: false } as const;

class Silent {
  posted: Asked[] = [];
  terminated = false;
  #heard: ((event: { data: Answered }) => void)[] = [];

  addEventListener(_: 'message', heard: (event: { data: Answered }) => void) {
    this.#heard.push(heard);
  }

  postMessage(asked: Asked) {
    this.posted.push(asked);
  }

  terminate() {
    this.terminated = true;
  }

  says(answer: Answered) {
    for (const heard of this.#heard) heard({ data: answer });
  }
}

function finding(sheet = loadedSheet(PARKS)) {
  const made: Silent[] = [];
  const finder = createFinder(sheet, () => made[made.push(new Silent()) - 1] as Silent);
  return { sheet, finder, made };
}

beforeEach(() => vi.useFakeTimers());
afterEach(() => vi.useRealTimers());

describe('the finder', () => {
  it('makes no worker until it is asked to look', () => {
    expect(finding().made).toHaveLength(0);
  });

  it('gives the worker the cells of the sheet with the first search, and not again while the sheet is as it was', async () => {
    const { sheet, finder, made } = finding();
    const first = finder.search(sheet.rows, [], pattern('Sands'));
    made[0]?.says({ ...SANDS, id: 1 });
    expect(await first).toEqual({ found: SANDS.found, veiled: false });
    void finder.search(sheet.rows, [], pattern('Devon'));
    expect(made).toHaveLength(1);
    expect(made[0]?.posted.map(({ id, load }) => [id, load?.cells.map((cells) => cells[NAME])])).toEqual([
      [1, ['Devon Cliffs', 'Golden Sands']],
      [2, undefined],
    ]);
    expect(made[0]?.posted[0]?.load).toMatchObject({ rows: sheet.rows, lists: sheet.columns.map(({ list }) => list) });
  });

  it('gives the cells again once the sheet has changed', () => {
    const { sheet, finder, made } = finding();
    void finder.search(sheet.rows, [], pattern('Sands'));
    sheet.edit([{ row: 1, column: NAME, value: 'Golden Beach' }]);
    void finder.search(sheet.rows, [], pattern('Sands'));
    expect(made[0]?.posted[1]?.load?.cells[1]?.[NAME]).toBe('Golden Beach');
  });

  it('answers an earlier search with nothing when a later one is asked for, keeps the worker, and takes only the answer to the later one', async () => {
    const { sheet, finder, made } = finding();
    const first = finder.search(sheet.rows, [], pattern('Sand'));
    const second = finder.search(sheet.rows, [], pattern('Sands'));
    expect(await first).toBeUndefined();
    made[0]?.says({ kind: 'found', id: 1, found: { codes: [1, 2, 3], width: 8 }, veiled: true });
    made[0]?.says({ ...SANDS, id: 2 });
    expect(await second).toEqual({ found: SANDS.found, veiled: false });
    expect([made.length, made[0]?.terminated]).toEqual([1, false]);
  });

  it('stops a worker that has worked on a search for two seconds, and says that the search was abandoned', async () => {
    const { sheet, finder, made } = finding();
    const search = finder.search(sheet.rows, [], pattern('(a+)+$'));
    made[0]?.says({ kind: 'started', id: 1 });
    vi.advanceTimersByTime(PATIENCE - 1);
    expect(made[0]?.terminated).toBe(false);
    vi.advanceTimersByTime(1);
    expect(made[0]?.terminated).toBe(true);
    expect(await search).toEqual({ found: { codes: [], width: sheet.columns.length, abandoned: true }, veiled: false });
    expect(PATIENCE).toBe(2000);
  });

  it('counts the two seconds from when the worker starts on a search, not from when it was asked', async () => {
    const { sheet, finder, made } = finding();
    const search = finder.search(sheet.rows, [], pattern('Sands'));
    vi.advanceTimersByTime(1500);
    made[0]?.says({ kind: 'started', id: 1 });
    vi.advanceTimersByTime(1500);
    expect(made[0]?.terminated).toBe(false);
    made[0]?.says({ ...SANDS, id: 1 });
    expect(await search).toEqual({ found: SANDS.found, veiled: false });
    vi.advanceTimersByTime(PATIENCE);
    expect(made[0]?.terminated).toBe(false);
  });

  it('makes a new worker after stopping one, and gives it the cells again', async () => {
    const { sheet, finder, made } = finding();
    const slow = finder.search(sheet.rows, [], pattern('(a+)+$'));
    made[0]?.says({ kind: 'started', id: 1 });
    vi.advanceTimersByTime(PATIENCE);
    await slow;
    const next = finder.search(sheet.rows, [], pattern('Sands'));
    expect(made).toHaveLength(2);
    expect(made[1]?.posted[0]).toMatchObject({ id: 2, query: { text: 'Sands' }, load: { rows: sheet.rows } });
    made[1]?.says({ ...SANDS, id: 2 });
    expect(await next).toEqual({ found: SANDS.found, veiled: false });
  });

  it('stops a worker that is still on an earlier search after two seconds, and asks a new worker for the later one', async () => {
    const { sheet, finder, made } = finding();
    const slow = finder.search(sheet.rows, [], pattern('(a+)+$'));
    made[0]?.says({ kind: 'started', id: 1 });
    vi.advanceTimersByTime(500);
    const later = finder.search(sheet.rows, [], pattern('Sands'));
    expect(await slow).toBeUndefined();
    vi.advanceTimersByTime(1500);
    expect([made[0]?.terminated, made.length]).toEqual([true, 2]);
    expect(made[1]?.posted[0]).toMatchObject({ id: 2, query: { text: 'Sands' }, load: { rows: sheet.rows } });
    made[0]?.says({ ...SANDS, id: 2 });
    made[1]?.says({ kind: 'started', id: 2 });
    made[1]?.says({ ...SANDS, id: 2 });
    expect(await later).toEqual({ found: SANDS.found, veiled: false });
  });

  it('never asks the worker about a pattern that cannot be read, or about no text', async () => {
    const { sheet, finder, made } = finding();
    expect(await finder.search(sheet.rows, [], pattern('(Sands'))).toEqual({ found: { codes: [], width: sheet.columns.length }, veiled: false });
    expect(await finder.search(sheet.rows, [], pattern(''))).toEqual({ found: { codes: [], width: sheet.columns.length }, veiled: false });
    expect(made).toHaveLength(0);
  });

  it('gives the text the worker wrote for a replacement', async () => {
    const { finder, made } = finding();
    const replaced = finder.replace([{ row: 1, column: NAME }], pattern('Sands'), 'Bay');
    expect(made[0]?.posted[0]).toMatchObject({ kind: 'replace', id: 1, targets: [{ row: 1, column: NAME }], replacement: 'Bay' });
    made[0]?.says({ kind: 'replaced', id: 1, values: ['Golden Bay'] });
    expect(await replaced).toEqual(['Golden Bay']);
  });

  it('stops a worker that has worked on a replacement for two seconds, and gives no text at all', async () => {
    const { finder, made } = finding();
    const replaced = finder.replace([{ row: 1, column: NAME }], pattern('(a+)+$'), 'Bay');
    made[0]?.says({ kind: 'started', id: 1 });
    vi.advanceTimersByTime(PATIENCE);
    expect(await replaced).toBe('abandoned');
    expect(made[0]?.terminated).toBe(true);
  });

  it('stops its worker when it is closed, and answers what it was asked with nothing', async () => {
    const { sheet, finder, made } = finding();
    const search = finder.search(sheet.rows, [], pattern('Sands'));
    finder.close();
    expect(await search).toBeUndefined();
    expect(made[0]?.terminated).toBe(true);
    vi.advanceTimersByTime(PATIENCE * 2);
    expect(made).toHaveLength(1);
  });
});
