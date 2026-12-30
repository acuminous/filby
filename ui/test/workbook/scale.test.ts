import { expect, it } from 'vitest';

import type { Document, EntityField } from '../../src/types';
import { Sheet } from '../../src/workbook/sheet';

const ROWS = 100_000;
const FIELDS = 30;
const LIMIT = 60_000;

const fields: EntityField[] = Array.from({ length: FIELDS }, (_, index) => ({ name: index === 0 ? 'Code' : `Field ${index}`, type: index === 0 ? 'TEXT' : index % 5 === 0 ? 'INTEGER' : 'TEXT', key: index === 0, nullable: index > 0, since: null }));
const code = (index: number) => `K${String(index).padStart(6, '0')}`;

function records(from: number, to: number) {
  const page: Document[] = [];
  for (let row = from; row < to; row++) {
    const record: Document = { Code: code(row) };
    for (let index = 1; index < FIELDS; index++) record[`Field ${index}`] = index % 5 === 0 ? row + index : `value ${row} ${index}`;
    page.push(record);
  }
  return page;
}

function timed(act: () => void) {
  const started = performance.now();
  act();
  return performance.now() - started;
}

it(
  'holds 100,000 rows of 30 fields, and edits them without walking every row for each draw',
  () => {
    const sheet = new Sheet({ entity: { fields }, enums: [], effective: '2027-01-01T00:00:00.000Z' });
    for (let from = 0; from < ROWS; from += 1000) sheet.append(records(from, from + 1000));
    sheet.finish();
    expect(sheet.size).toBe(ROWS);

    const everyOther = sheet.rows.filter((row) => row % 2 === 0);
    const replaced = timed(() => {
      sheet.edit(everyOther.map((row) => ({ row, column: 7, value: 'replaced' })));
    });
    expect(sheet.counts.changed).toBe(ROWS / 2);

    const [row] = sheet.addRows(50_000).added;
    sheet.edit([{ row: row ?? 0, column: 0, value: code(99_999) }]);
    expect(sheet.isDuplicate(99_999)).toBe(true);
    expect(sheet.positionOf(row ?? 0)).toBe(50_001);

    const window = sheet.rows.slice(50_000, 50_060);
    const draws = 1000;
    const drawing = timed(() => {
      for (let draw = 0; draw < draws; draw++) {
        sheet.changedRows();
        sheet.canRevert({ rows: 'all', columns: 'all' });
        sheet.canRevert({ rows: 'all', columns: [3] });
        expect(sheet.counts.added).toBe(1);
        expect(sheet.failureCount).toBe(2);
        for (const shown of window) {
          sheet.status(shown);
          sheet.isDuplicate(shown);
          for (let column = 0; column < FIELDS; column++) {
            sheet.value(shown, column);
            sheet.isChanged(shown, column);
            sheet.failure(shown, column);
          }
        }
      }
    });
    expect(drawing / draws).toBeLessThan(50);

    const pasted = timed(() => {
      sheet.paste(
        { rows: [], column: 0 },
        Array.from({ length: 5000 }, (_, index) => [code(ROWS + index), 'pasted']),
      );
    });
    expect(sheet.size).toBe(ROWS + 5001);
    expect(sheet.changedRows()).toHaveLength(ROWS / 2 + 5001);

    const sorted = timed(() => {
      sheet.keyOrder();
    });
    expect(sheet.positionOf(row ?? 0)).toBe(ROWS);

    const written = sheet.written();
    expect(written.set).toHaveLength(ROWS / 2 + 5001);
        expect(sheet.check()).toHaveLength(2);

    const stored = sheet.stored();
    const again = new Sheet({ entity: { fields }, enums: [], effective: sheet.effective });
    again.append(records(0, ROWS));
    again.finish();
    const restored = timed(() => {
      expect(again.restore(stored)).toBe(0);
    });
    expect(again.counts).toEqual(sheet.counts);
    expect(again.rows.slice(-5001).map((each) => again.value(each, 0))).toEqual(sheet.rows.slice(-5001).map((each) => sheet.value(each, 0)));

    expect(stored.changed).toHaveLength(ROWS / 2);

    const undone = timed(() => {
      while (sheet.canUndo) sheet.undo();
    });
    expect(sheet.size).toBe(ROWS);
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(sheet.failureCount).toBe(0);

    const reverted = timed(() => {
      sheet.redo();
      sheet.revert({ rows: 'all', columns: 'all' });
    });
    expect(sheet.counts.changed).toBe(0);

    for (const time of [replaced, pasted, sorted, restored, undone, reverted]) expect(time).toBeLessThan(LIMIT / 6);
  },
  LIMIT,
);
