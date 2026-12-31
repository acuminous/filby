import { describe, expect, it, vi } from 'vitest';

import { type Change, Sheet } from '../../src/workbook/sheet';
import { CODE, DETAILS, ENUMS, FIELDS, GRADE, NAME, OPEN, PRICE, RECORDS, SEASON, TAGS, added, emptySheet, loadedSheet } from './fixtures';

const [DC, GS, PR] = [0, 1, 2];
const codes = (sheet: ReturnType<typeof loadedSheet>, rows = sheet.rows) => rows.map((row) => sheet.value(row, CODE));

describe('a sheet', () => {
  it('is one entity, with the key columns first', () => {
    const sheet = loadedSheet();
    expect(sheet.columns.map(({ name }) => name)).toEqual(['Code', 'Season', 'Name', 'Grade', 'Price', 'Open', 'Details', 'Tags']);
    expect(sheet.keyCount).toBe(2);
  });

  it('says which entity it is when it is made from a whole declaration, and not otherwise', () => {
    expect(loadedSheet().entity).toBeUndefined();
    expect(new Sheet({ entity: { name: 'Park', version: 2, fields: FIELDS }, enums: ENUMS }).entity).toEqual({ name: 'Park', version: 2 });
  });

  it('holds each row in force as text, in field order', () => {
    const sheet = loadedSheet();
    expect(sheet.size).toBe(3);
    expect(sheet.cells(DC)).toEqual(['DC', '2026', 'Devon Cliffs', 'A', '10.50', 'true', '{"pool":true,"pitches":3}', 'sea, cliff']);
    expect(sheet.cells(PR)).toEqual(['PR', '2026', null, null, null, null, null, null]);
  });

  it('knows whether it is still loading', () => {
    const sheet = emptySheet();
    expect(sheet.loading).toBe(true);
    sheet.append(RECORDS.slice(0, 2));
    expect(sheet.loading).toBe(true);
    expect(sheet.size).toBe(2);
    sheet.append(RECORDS.slice(2));
    sheet.finish();
    expect(sheet.loading).toBe(false);
    expect(sheet.size).toBe(3);
    expect(() => sheet.append(RECORDS)).toThrow('finished loading');
  });

  it('does not check until it has loaded', () => {
    const sheet = emptySheet();
    sheet.append(RECORDS.slice(0, 1));
    expect(sheet.check()).toBeUndefined();
    sheet.finish();
    expect(sheet.check()).toEqual([]);
  });

  it('marks an added row as a duplicate when the row in force with its key arrives later', () => {
    const sheet = emptySheet();
    sheet.append(RECORDS.slice(0, 1));
    const row = added(sheet, DC, { [CODE]: 'PR', [SEASON]: '2026' });
    expect(sheet.isDuplicate(row)).toBe(false);
    const change = sheet.append(RECORDS.slice(1));
    expect(sheet.isDuplicate(row)).toBe(true);
    expect(sheet.isDuplicate(PR)).toBe(true);
    expect([...change.rows].sort()).toEqual([row, PR]);
  });
});

describe('cells', () => {
  it('shows the value in force until the user changes it', () => {
    const sheet = loadedSheet();
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(sheet.isChanged(DC, NAME)).toBe(false);
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Cliffs Holiday Park' }]);
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs Holiday Park');
    expect(sheet.inForce(DC, NAME)).toBe('Devon Cliffs');
    expect(sheet.isChanged(DC, NAME)).toBe(true);
    expect(sheet.isChanged(DC, GRADE)).toBe(false);
    expect(sheet.cells(DC).slice(0, 3)).toEqual(['DC', '2026', 'Devon Cliffs Holiday Park']);
  });

  it('does not count a value that equals the value in force as a change', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'Other' }]);
    expect(sheet.status(DC)).toBe('changed');
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Cliffs' }]);
    expect(sheet.isChanged(DC, NAME)).toBe(false);
    expect(sheet.status(DC)).toBe('inForce');
    expect(sheet.counts.changed).toBe(0);
    expect(sheet.edit([{ row: GS, column: NAME, value: 'Golden Sands' }]).rows.size).toBe(0);
    expect(sheet.canUndo).toBe(true);
  });

  it('sets NULL for an empty value, and reads an empty string in force as blank', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: '' }]);
    expect(sheet.value(DC, NAME)).toBeNull();
    expect(sheet.isChanged(DC, NAME)).toBe(true);
    expect(sheet.value(PR, NAME)).toBeNull();
    sheet.edit([{ row: PR, column: NAME, value: '' }]);
    expect(sheet.isChanged(PR, NAME)).toBe(false);
  });

  it('compares by type', () => {
    const sheet = loadedSheet();
    sheet.edit([
      { row: DC, column: PRICE, value: '10.5' },
      { row: DC, column: OPEN, value: 't' },
      { row: DC, column: DETAILS, value: '{ "pitches": 3,\n "pool": true }' },
      { row: DC, column: TAGS, value: 'sea,cliff' },
    ]);
    expect(sheet.status(DC)).toBe('inForce');
    sheet.edit([{ row: DC, column: PRICE, value: '10.51' }]);
    expect(sheet.isChanged(DC, PRICE)).toBe(true);
  });

  it('holds a JSON value on one line', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: DETAILS, value: '{\n  "pool": false\n}' }]);
    expect(sheet.value(DC, DETAILS)).toBe('{"pool":false}');
  });

  it('does not change a key cell of a row in force', () => {
    const sheet = loadedSheet();
    const change = sheet.edit([{ row: DC, column: CODE, value: 'XX' }]);
    expect(sheet.value(DC, CODE)).toBe('DC');
    expect(change.refused).toEqual([{ row: DC, column: CODE, reason: 'key' }]);
    expect(sheet.isReadOnly(DC, CODE)).toBe(true);
    expect(sheet.isReadOnly(DC, NAME)).toBe(false);
    expect(sheet.canUndo).toBe(false);
  });

  it('changes a key cell of an added row', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC);
    expect(sheet.isReadOnly(row, CODE)).toBe(false);
    sheet.edit([{ row, column: CODE, value: 'NQ' }]);
    expect(sheet.value(row, CODE)).toBe('NQ');
  });

  it('does not change a cell of a deleted row', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([DC]);
    const change = sheet.edit([{ row: DC, column: NAME, value: 'Other' }]);
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(change.refused).toEqual([{ row: DC, column: NAME, reason: 'deleted' }]);
    expect(sheet.isReadOnly(DC, NAME)).toBe(true);
  });

  it('takes a typed enum value only if the enum lists it', () => {
    const sheet = loadedSheet();
    const change = sheet.edit([
      { row: DC, column: GRADE, value: 'D' },
      { row: GS, column: GRADE, value: 'C' },
    ]);
    expect(sheet.value(DC, GRADE)).toBe('A');
    expect(sheet.value(GS, GRADE)).toBe('C');
    expect(change.refused).toEqual([{ row: DC, column: GRADE, reason: 'enum', message: '"D" is not one of A, B, C' }]);
    expect(sheet.failureCount).toBe(0);
  });

  it('keeps a pasted enum value that is not listed and marks it as failing', () => {
    const sheet = loadedSheet();
    const change = sheet.edit([{ row: DC, column: GRADE, value: 'D' }], 'pasted');
    expect(change.refused).toEqual([]);
    expect(sheet.value(DC, GRADE)).toBe('D');
    expect(sheet.failure(DC, GRADE)).toEqual({ kind: 'enum', message: '"D" is not one of A, B, C' });
    expect(sheet.failureCount).toBe(1);
    sheet.edit([{ row: DC, column: GRADE, value: 'B' }]);
    expect(sheet.failure(DC, GRADE)).toBeUndefined();
    expect(sheet.failureCount).toBe(0);
  });

  it('refuses typed text that is not valid JSON and keeps pasted text that is not, marked as failing', () => {
    const sheet = loadedSheet();
    const typed = sheet.edit([{ row: DC, column: DETAILS, value: '{ pool }' }]);
    expect(typed.refused[0]?.reason).toBe('json');
    expect(typed.refused[0]?.message).toBeTruthy();
    expect(sheet.value(DC, DETAILS)).toBe('{"pool":true,"pitches":3}');
    sheet.edit([{ row: DC, column: DETAILS, value: '{ pool }' }], 'pasted');
    expect(sheet.value(DC, DETAILS)).toBe('{ pool }');
    expect(sheet.failure(DC, DETAILS)?.kind).toBe('json');
  });

  it('clears the cells of a selection, leaving read-only cells alone', () => {
    const sheet = loadedSheet();
    const change = sheet.clear({ rows: [DC], columns: 'all' });
    expect(sheet.cells(DC)).toEqual(['DC', '2026', null, null, null, null, null, null]);
    expect(change.refused).toEqual([]);
    sheet.undo();
    expect(sheet.status(DC)).toBe('inForce');
  });
});

describe('rows', () => {
  it('are in force, added, changed or deleted', () => {
    const sheet = loadedSheet();
    const row = added(sheet, PR);
    sheet.edit([{ row: DC, column: NAME, value: 'Other' }]);
    sheet.deleteRows([GS]);
    expect([DC, GS, PR, row].map((each) => sheet.status(each))).toEqual(['changed', 'deleted', 'inForce', 'added']);
  });

  it('puts an added row where the user asked, with every cell NULL', () => {
    const sheet = loadedSheet();
    const change = sheet.addRows(DC);
    const [row] = change.added;
    expect(change.structure).toBe(true);
    expect(sheet.rows).toEqual([DC, row, GS, PR]);
    expect(sheet.cells(row ?? 0)).toEqual([null, null, null, null, null, null, null, null]);
    const [top] = sheet.addRows(null).added;
    expect(sheet.rows).toEqual([top, DC, row, GS, PR]);
  });

  it('leaves an added row where it was put when its key is typed', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'ZZ', [SEASON]: '2026' });
    expect(sheet.rows).toEqual([DC, row, GS, PR]);
  });

  it('adds several rows at once', () => {
    const sheet = loadedSheet();
    const rows = sheet.addRows(GS, 3).added;
    expect(sheet.rows).toEqual([DC, GS, ...rows, PR]);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, GS, PR]);
  });

  it('copies a row beneath it, key included', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    const [copy] = sheet.copyRows([DC]).added;
    expect(sheet.rows).toEqual([DC, copy, GS, PR]);
    expect(sheet.cells(copy ?? 0)).toEqual(['DC', '2026', 'Devon', 'A', '10.50', 'true', '{"pool":true,"pitches":3}', 'sea, cliff']);
    expect(sheet.isDuplicate(DC)).toBe(true);
    expect(sheet.isDuplicate(copy ?? 0)).toBe(true);
  });

  it('copies several rows as one block beneath the last of them', () => {
    const sheet = loadedSheet();
    const copies = sheet.copyRows([DC, GS]).added;
    expect(copies).toHaveLength(2);
    expect(sheet.rows).toEqual([DC, GS, ...copies, PR]);
    expect(copies.map((row) => sheet.value(row, CODE))).toEqual(['DC', 'GS']);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.canUndo).toBe(false);
  });

  it('leaves a list of rows read before a change as it was', () => {
    const sheet = loadedSheet();
    const before = sheet.rows;
    const row = added(sheet, DC);
    const between = sheet.rows;
    sheet.deleteRows([row]);
    expect(before).toEqual([DC, GS, PR]);
    expect(between).toEqual([DC, row, GS, PR]);
  });

  it('marks a row in force as deleted, and drops what was typed in it', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    sheet.deleteRows([DC]);
    expect(sheet.status(DC)).toBe('deleted');
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 1 });
    expect(sheet.deleteRows([DC]).rows.size).toBe(0);
  });

  it('removes an added row that is deleted', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [NAME]: 'New' });
    const change = sheet.deleteRows([row]);
    expect(change.structure).toBe(true);
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.has(row)).toBe(false);
    expect(sheet.counts.added).toBe(0);
  });

  it('marks an added row whose key is in force as a duplicate, with the row in force', () => {
    const sheet = loadedSheet();
    const row = added(sheet, PR, { [CODE]: 'GS' });
    expect(sheet.isDuplicate(row)).toBe(false);
    const change = sheet.edit([{ row, column: SEASON, value: '2026' }]);
    expect(sheet.isDuplicate(row)).toBe(true);
    expect(sheet.isDuplicate(GS)).toBe(true);
    expect(sheet.status(GS)).toBe('inForce');
    expect(sheet.status(row)).toBe('added');
    expect(change.rows).toEqual(new Set([row, GS]));
    expect(sheet.failure(row, CODE)).toEqual({ kind: 'duplicate', message: 'Another row has this key' });
    expect(sheet.failure(GS, SEASON)?.kind).toBe('duplicate');
    expect(sheet.failure(GS, NAME)).toBeUndefined();
    expect(sheet.failureCount).toBe(4);
  });

  it('marks each row with the same key as soon as the second exists, and clears the marks when one changes', () => {
    const sheet = loadedSheet();
    const first = added(sheet, PR, { [CODE]: 'NQ', [SEASON]: '2026' });
    const second = added(sheet, first, { [CODE]: 'NQ' });
    expect(sheet.isDuplicate(first)).toBe(false);
    sheet.edit([{ row: second, column: SEASON, value: '2026.0' }]);
    expect([first, second].map((row) => sheet.isDuplicate(row))).toEqual([true, true]);
    const third = sheet.copyRows([second]).added[0] ?? 0;
    expect([first, second, third].map((row) => sheet.isDuplicate(row))).toEqual([true, true, true]);
    sheet.deleteRows([third]);
    expect([first, second].map((row) => sheet.isDuplicate(row))).toEqual([true, true]);
    const change = sheet.edit([{ row: second, column: SEASON, value: '2027' }]);
    expect([first, second].map((row) => sheet.isDuplicate(row))).toEqual([false, false]);
    expect(change.rows).toEqual(new Set([first, second]));
    expect(sheet.failureCount).toBe(0);
  });

  it('still counts the key of a deleted row, because a change set takes one row for each key', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    const row = added(sheet, GS, { [CODE]: 'GS', [SEASON]: '2026' });
    expect(sheet.isDuplicate(row)).toBe(true);
    expect(sheet.isDuplicate(GS)).toBe(true);
  });

  it('gives the counts of added, changed and deleted rows', () => {
    const sheet = loadedSheet();
    added(sheet, DC);
    added(sheet, DC);
    sheet.edit([
      { row: DC, column: NAME, value: 'Devon' },
      { row: DC, column: GRADE, value: 'B' },
    ]);
    sheet.deleteRows([PR]);
    expect(sheet.counts).toEqual({ added: 2, changed: 1, deleted: 1 });
  });

  it('gives the list of changed rows in the order of the sheet', () => {
    const sheet = loadedSheet();
    expect(sheet.changedRows()).toEqual([]);
    sheet.deleteRows([PR]);
    const row = added(sheet, DC);
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    expect(sheet.changedRows()).toEqual([DC, row, PR]);
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Cliffs' }]);
    expect(sheet.changedRows()).toEqual([row, PR]);
    expect(sheet.changedRows()).toBe(sheet.changedRows());
  });

  it('finds where a row is', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC);
    expect(sheet.positionOf(row)).toBe(1);
    expect(sheet.positionOf(PR)).toBe(3);
  });
});

describe('key order', () => {
  it('puts the added rows where their keys belong and rows with no key last', () => {
    const sheet = loadedSheet();
    const late = added(sheet, null, { [CODE]: 'ZZ', [SEASON]: '2026' });
    const blank = added(sheet, null, { [NAME]: 'No key yet' });
    const early = added(sheet, PR, { [CODE]: 'AA', [SEASON]: '2026' });
    const middle = added(sheet, PR, { [CODE]: 'GS', [SEASON]: '2025' });
    const change = sheet.keyOrder();
    expect(sheet.rows).toEqual([early, DC, middle, GS, PR, late, blank]);
    expect(change.structure).toBe(true);
    expect(sheet.changedRows()).toEqual([early, middle, late, blank]);
  });

  it('orders a numeric key as a number', () => {
    const sheet = loadedSheet();
    const ten = added(sheet, null, { [CODE]: 'XX', [SEASON]: '10' });
    const nine = added(sheet, null, { [CODE]: 'XX', [SEASON]: '9' });
    sheet.keyOrder();
    expect(sheet.rows).toEqual([DC, GS, PR, nine, ten]);
  });

  it('is not a step of undo', () => {
    const sheet = loadedSheet();
    const row = added(sheet, null, { [CODE]: 'ZZ', [SEASON]: '2026' });
    sheet.keyOrder();
    sheet.undo();
    expect(sheet.value(row, SEASON)).toBeNull();
    expect(sheet.rows).toEqual([DC, GS, PR, row]);
  });
});

describe('revert', () => {
  it('puts a changed cell of the selection back to the value in force', () => {
    const sheet = loadedSheet();
    sheet.edit([
      { row: DC, column: NAME, value: 'Devon' },
      { row: DC, column: GRADE, value: 'C' },
    ]);
    sheet.revert({ rows: [DC], columns: [NAME] });
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(sheet.value(DC, GRADE)).toBe('C');
    sheet.revert({ rows: [DC], columns: [GRADE] });
    expect(sheet.status(DC)).toBe('inForce');
  });

  it('brings a deleted row back', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    sheet.revert({ rows: [GS], columns: [NAME] });
    expect(sheet.status(GS)).toBe('inForce');
  });

  it('removes an added row only when the whole row is selected', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [NAME]: 'New' });
    sheet.revert({ rows: [row], columns: [NAME, GRADE] });
    expect(sheet.has(row)).toBe(true);
    expect(sheet.value(row, NAME)).toBe('New');
    sheet.revert({ rows: [row], columns: 'all' });
    expect(sheet.has(row)).toBe(false);
    expect(sheet.rows).toEqual([DC, GS, PR]);
  });

  it('treats a selection of every column as the whole row', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC);
    const every = sheet.columns.map((_, index) => index);
    expect(sheet.canRevert({ rows: [row], columns: every })).toBe(true);
    sheet.revert({ rows: [row], columns: every });
    expect(sheet.has(row)).toBe(false);
  });

  it('says whether a selection holds anything to revert', () => {
    const sheet = loadedSheet();
    expect(sheet.canRevert({ rows: 'all', columns: 'all' })).toBe(false);
    const row = added(sheet, PR);
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    expect(sheet.canRevert({ rows: [DC], columns: [NAME] })).toBe(true);
    expect(sheet.canRevert({ rows: [DC], columns: [GRADE] })).toBe(false);
    expect(sheet.canRevert({ rows: [GS], columns: 'all' })).toBe(false);
    expect(sheet.canRevert({ rows: [row], columns: [NAME] })).toBe(false);
    expect(sheet.canRevert({ rows: [row], columns: 'all' })).toBe(true);
    expect(sheet.canRevert({ rows: 'all', columns: [NAME] })).toBe(true);
    expect(sheet.canRevert({ rows: 'all', columns: [GRADE] })).toBe(false);
    expect(sheet.canRevert({ rows: 'all', columns: 'all' })).toBe(true);
    sheet.deleteRows([GS]);
    expect(sheet.canRevert({ rows: [GS], columns: [GRADE] })).toBe(true);
    expect(sheet.canRevert({ rows: 'all', columns: [GRADE] })).toBe(true);
  });

  it('resets the sheet when everything is selected, as one step of undo', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'DC', [SEASON]: '2026' });
    sheet.edit([{ row: GS, column: GRADE, value: 'D' }], 'pasted');
    sheet.deleteRows([PR]);
    sheet.revert({ rows: 'all', columns: 'all' });
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(sheet.failureCount).toBe(0);
    expect(sheet.changedRows()).toEqual([]);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, row, GS, PR]);
    expect(sheet.counts).toEqual({ added: 1, changed: 1, deleted: 1 });
    expect(sheet.value(GS, GRADE)).toBe('D');
    expect(sheet.failureCount).toBe(5);
  });
});

describe('undo and redo', () => {
  it('undoes and redoes a change to a cell', () => {
    const sheet = loadedSheet();
    expect(sheet.canUndo).toBe(false);
    sheet.edit([{ row: DC, column: NAME, value: 'Devon' }]);
    expect(sheet.canUndo).toBe(true);
    const change = sheet.undo();
    expect(change.rows).toEqual(new Set([DC]));
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
    expect(sheet.status(DC)).toBe('inForce');
    expect(sheet.canRedo).toBe(true);
    sheet.redo();
    expect(sheet.value(DC, NAME)).toBe('Devon');
    expect(sheet.canRedo).toBe(false);
  });

  it('treats one action as one step, however many cells it changes', () => {
    const sheet = loadedSheet();
    sheet.edit([
      { row: DC, column: NAME, value: 'One' },
      { row: GS, column: NAME, value: 'Two' },
      { row: PR, column: NAME, value: 'Three' },
    ]);
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
    expect(sheet.canUndo).toBe(false);
    sheet.redo();
    expect(sheet.counts.changed).toBe(3);
  });

  it('undoes and redoes the removal of added rows that are apart', () => {
    const sheet = loadedSheet();
    const first = added(sheet, DC, { [NAME]: 'First' });
    const second = added(sheet, GS, { [NAME]: 'Second' });
    const third = added(sheet, second, { [NAME]: 'Third' });
    sheet.revert({ rows: 'all', columns: 'all' });
    expect(sheet.rows).toEqual([DC, GS, PR]);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, first, GS, second, third, PR]);
    expect([first, second, third].map((row) => sheet.value(row, NAME))).toEqual(['First', 'Second', 'Third']);
    sheet.redo();
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.counts.added).toBe(0);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, first, GS, second, third, PR]);
  });

  it('undoes and redoes adding, copying and deleting rows', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [NAME]: 'New' });
    const [copy] = sheet.copyRows([row]).added;
    sheet.edit([{ row: GS, column: NAME, value: 'Golden' }]);
    sheet.deleteRows([GS, row]);
    expect(sheet.rows).toEqual([DC, copy, GS, PR]);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, row, copy, GS, PR]);
    expect(sheet.value(row, NAME)).toBe('New');
    expect(sheet.status(GS)).toBe('changed');
    expect(sheet.value(GS, NAME)).toBe('Golden');
    sheet.undo();
    sheet.undo();
    expect(sheet.rows).toEqual([DC, row, GS, PR]);
    sheet.undo();
    sheet.undo();
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.canUndo).toBe(false);
    for (let step = 0; step < 5; step++) sheet.redo();
    expect(sheet.rows).toEqual([DC, copy, GS, PR]);
    expect(sheet.status(GS)).toBe('deleted');
    expect(sheet.counts).toEqual({ added: 1, changed: 0, deleted: 1 });
  });

  it('keeps duplicates and failures right through undo and redo', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC);
    sheet.paste({ rows: [row], column: CODE }, [['GS', '2026', 'Copy', 'Z']]);
    expect(sheet.failureCount).toBe(5);
    sheet.undo();
    expect(sheet.failureCount).toBe(0);
    expect(sheet.isDuplicate(GS)).toBe(false);
    sheet.redo();
    expect(sheet.failureCount).toBe(5);
    expect(sheet.isDuplicate(GS)).toBe(true);
  });

  it('forgets what was undone when a new action is taken', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'One' }]);
    sheet.undo();
    sheet.edit([{ row: DC, column: NAME, value: 'Two' }]);
    expect(sheet.canRedo).toBe(false);
  });

  it('does not record an action that changed nothing', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: DC, column: NAME, value: 'Devon Cliffs' }]);
    sheet.revert({ rows: 'all', columns: 'all' });
    expect(sheet.canUndo).toBe(false);
  });

  it('makes several actions one step when they are grouped', () => {
    const sheet = loadedSheet();
    const change = sheet.transact(() => {
      const [row] = sheet.addRows(PR).added;
      sheet.edit([{ row: row ?? 0, column: NAME, value: 'New' }]);
      sheet.deleteRows([DC]);
    });
    expect(change.added).toHaveLength(1);
    expect(change.rows.size).toBe(2);
    sheet.undo();
    expect(sheet.rows).toEqual([DC, GS, PR]);
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
    expect(sheet.canUndo).toBe(false);
  });
});

describe('what the screen is told', () => {
  it('names the rows an action touched and says whether rows moved', () => {
    const sheet = loadedSheet();
    const heard: Change[] = [];
    sheet.subscribe((change) => heard.push(change));
    const version = sheet.version;
    const change = sheet.edit([{ row: GS, column: NAME, value: 'Golden' }]);
    expect(heard).toEqual([change]);
    expect(change.rows).toEqual(new Set([GS]));
    expect(change.cells).toEqual([{ row: GS, column: NAME }]);
    expect(change.structure).toBe(false);
    expect(sheet.version).toBeGreaterThan(version);
  });

  it('stops telling a listener that has left', () => {
    const sheet = loadedSheet();
    const listener = vi.fn();
    const leave = sheet.subscribe(listener);
    leave();
    sheet.edit([{ row: GS, column: NAME, value: 'Golden' }]);
    expect(listener).not.toHaveBeenCalled();
  });

  it('keeps its version when nothing changed', () => {
    const sheet = loadedSheet();
    const version = sheet.version;
    sheet.edit([{ row: GS, column: CODE, value: 'XX' }]);
    expect(sheet.version).toBe(version);
  });
});

describe('the checks the browser can make', () => {
  it('finds a duplicate key', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'DC', [SEASON]: '2026' });
    expect(sheet.check()).toEqual([
      { row: DC, column: CODE, failure: { kind: 'duplicate', message: 'Another row has this key' } },
      { row: DC, column: SEASON, failure: { kind: 'duplicate', message: 'Another row has this key' } },
      { row, column: CODE, failure: { kind: 'duplicate', message: 'Another row has this key' } },
      { row, column: SEASON, failure: { kind: 'duplicate', message: 'Another row has this key' } },
    ]);
  });

  it('finds a key cell that is NULL, when asked to check', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ' });
    expect(sheet.failed()).toEqual([]);
    expect(sheet.failure(row, SEASON)).toBeUndefined();
    expect(sheet.check()).toEqual([{ row, column: SEASON, failure: { kind: 'nullKey', message: 'Season is empty' } }]);
  });

  it('finds a value outside the list of an enum, and text that is not valid JSON', () => {
    const sheet = loadedSheet();
    sheet.paste({ rows: [GS], column: GRADE }, [['D', '', '', '[1,']]);
    const failures = sheet.check() ?? [];
    expect(failures.map(({ row, column, failure }) => [row, column, failure.kind])).toEqual([
      [GS, GRADE, 'enum'],
      [GS, DETAILS, 'json'],
    ]);
  });

  it('finds nothing in a sheet with no changes', () => {
    expect(loadedSheet().check()).toEqual([]);
  });
});

describe('paste', () => {
  it('goes in by cell order from the first cell, with a blank cell as NULL', () => {
    const sheet = loadedSheet();
    const change = sheet.paste({ rows: [DC, GS], column: NAME }, [
      ['One', 'B', ''],
      ['Two', '', '9.99'],
    ]);
    expect(sheet.cells(DC).slice(NAME, PRICE + 1)).toEqual(['One', 'B', null]);
    expect(sheet.cells(GS).slice(NAME, PRICE + 1)).toEqual(['Two', null, '9.99']);
    expect(change.rows).toEqual(new Set([DC, GS]));
    sheet.undo();
    expect(sheet.counts.changed).toBe(0);
  });

  it('adds rows when it runs past the last row, as one step of undo', () => {
    const sheet = loadedSheet();
    const change = sheet.paste({ rows: [PR], column: CODE }, [
      ['PR', '2026', 'Presthaven'],
      ['QQ', '2026', 'First'],
      ['RR', '2026', 'Second'],
    ]);
    expect(change.added).toHaveLength(2);
    expect(codes(sheet)).toEqual(['DC', 'GS', 'PR', 'QQ', 'RR']);
    expect(sheet.value(PR, NAME)).toBe('Presthaven');
    expect(sheet.counts).toEqual({ added: 2, changed: 1, deleted: 0 });
    sheet.undo();
    expect(codes(sheet)).toEqual(['DC', 'GS', 'PR']);
    expect(sheet.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
  });

  it('does not write to a key cell of a row in force, or to a deleted row', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    const change = sheet.paste({ rows: [DC, GS], column: SEASON }, [
      ['1999', 'One'],
      ['1999', 'Two'],
    ]);
    expect(sheet.cells(DC).slice(0, 3)).toEqual(['DC', '2026', 'One']);
    expect(sheet.cells(GS).slice(0, 3)).toEqual(['GS', '2026', 'Golden Sands']);
    expect(change.refused.map(({ row, column, reason }) => [row, column, reason])).toEqual([
      [DC, SEASON, 'key'],
      [GS, SEASON, 'deleted'],
      [GS, NAME, 'deleted'],
    ]);
  });

  it('does not count as refused a value that the cell already holds', () => {
    const sheet = loadedSheet();
    sheet.deleteRows([GS]);
    const change = sheet.paste({ rows: [DC, GS], column: CODE }, [
      ['DC', '2026.0', 'One'],
      ['GS', '2026', 'Golden Sands'],
    ]);
    expect(change.refused).toEqual([]);
    expect(sheet.value(DC, NAME)).toBe('One');
    expect(sheet.value(DC, SEASON)).toBe('2026');
  });

  it('drops what falls beyond the last column', () => {
    const sheet = loadedSheet();
    sheet.paste({ rows: [DC], column: TAGS }, [['sand', 'beyond']]);
    expect(sheet.value(DC, TAGS)).toBe('sand');
  });
});

describe('what is written', () => {
  it('gives every added or changed row whole, and the key of every deleted row', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ', [SEASON]: '2026', [NAME]: 'Newquay' });
    sheet.edit([{ row: GS, column: GRADE, value: 'C' }]);
    sheet.deleteRows([PR]);
    expect(sheet.written()).toEqual({
      set: [
        { row, cells: ['NQ', '2026', 'Newquay', null, null, null, null, null] },
        { row: GS, cells: ['GS', '2026', 'Golden Sands', 'C', '8.00', 'false', null, null] },
      ],
      deleted: [{ row: PR, key: ['PR', '2026'] }],
    });
  });

  it('gives nothing for a sheet with no changes', () => {
    expect(loadedSheet().written()).toEqual({ set: [], deleted: [] });
  });
});

describe('what puts back the rows in force', () => {
  it('gives every changed or deleted row whole as it was in force, and the key of every added row', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ', [SEASON]: '2026', [NAME]: 'Newquay' });
    sheet.edit([{ row: GS, column: GRADE, value: 'C' }]);
    sheet.deleteRows([PR]);
    expect(sheet.reversed()).toEqual({
      set: [
        { row: GS, cells: ['GS', '2026', 'Golden Sands', 'B', '8.00', 'false', null, null] },
        { row: PR, cells: ['PR', '2026', null, null, null, null, null, null] },
      ],
      deleted: [{ row, key: ['NQ', '2026'] }],
    });
  });

  it('gives nothing for a sheet with no changes', () => {
    expect(loadedSheet().reversed()).toEqual({ set: [], deleted: [] });
    expect(loadedSheet().emptyInForce()).toEqual([]);
  });

  it('names each empty value in force in a changed or deleted row, whether or not she typed over it', () => {
    const sheet = loadedSheet();
    expect(sheet.emptyInForce()).toEqual([]);
    sheet.edit([{ row: PR, column: NAME, value: 'Primrose' }]);
    sheet.edit([{ row: GS, column: GRADE, value: 'C' }]);
    expect(sheet.emptyInForce()).toEqual([
      { row: GS, column: TAGS },
      { row: PR, column: NAME },
    ]);
    sheet.deleteRows([PR]);
    expect(sheet.emptyInForce()).toEqual([
      { row: GS, column: TAGS },
      { row: PR, column: NAME },
    ]);
  });
});

describe('what is stored', () => {
  it('keeps only the typed cells, the added rows and the keys of the deleted rows', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'NQ', [NAME]: 'Newquay' });
    added(sheet, row, { [NAME]: 'Second' });
    added(sheet, null);
    sheet.edit([{ row: GS, column: GRADE, value: 'C' }]);
    sheet.edit([{ row: GS, column: NAME, value: '' }]);
    sheet.deleteRows([PR]);
    expect(sheet.stored()).toEqual({
      changed: [{ key: ['GS', '2026'], cells: { Grade: 'C', Name: null } }],
      deleted: [['PR', '2026']],
      added: [
        { after: null, cells: {} },
        { after: ['DC', '2026'], cells: { Code: 'NQ', Name: 'Newquay' } },
        { after: ['DC', '2026'], cells: { Name: 'Second' } },
      ],
    });
  });

  it('puts stored work back on a sheet loaded again, failing values included', () => {
    const sheet = loadedSheet();
    const row = added(sheet, DC, { [CODE]: 'GS', [SEASON]: '2026' });
    added(sheet, row, { [NAME]: 'Second' });
    sheet.edit([{ row: GS, column: GRADE, value: 'D' }], 'pasted');
    sheet.deleteRows([PR]);
    const stored = JSON.parse(JSON.stringify(sheet.stored()));

    const again = loadedSheet();
    expect(again.restore(stored)).toBe(0);
    expect(again.stored()).toEqual(stored);
    expect(again.counts).toEqual({ added: 2, changed: 1, deleted: 1 });
    expect(codes(again)).toEqual(['DC', 'GS', null, 'GS', 'PR']);
    expect(again.failureCount).toBe(sheet.failureCount);
    expect(again.canUndo).toBe(false);
  });

  it('puts back rows added in several places, each where it was, in one step', () => {
    const sheet = loadedSheet();
    added(sheet, null, { [NAME]: 'First' });
    added(sheet, DC, { [NAME]: 'After Devon Cliffs' });
    added(sheet, PR, { [NAME]: 'Last' });
    const first = added(sheet, GS, { [NAME]: 'After Golden Sands' });
    added(sheet, first, { [NAME]: 'And another' });
    const again = loadedSheet();
    const changes: number[] = [];
    again.subscribe(({ added }) => changes.push(added.length));
    expect(again.restore(sheet.stored())).toBe(0);
    expect(again.rows.map((row) => again.value(row, NAME))).toEqual(['First', 'Devon Cliffs', 'After Devon Cliffs', 'Golden Sands', 'After Golden Sands', 'And another', null, 'Last']);
    expect(changes).toEqual([5]);
    expect(again.changedRows()).toHaveLength(5);
  });

  it('puts back a pasted value that an enum does not list, still marked as failing', () => {
    const sheet = loadedSheet();
    sheet.paste({ rows: [DC], column: GRADE }, [['D']]);
    const again = loadedSheet();
    expect(again.restore(sheet.stored())).toBe(0);
    expect(again.value(DC, GRADE)).toBe('D');
    expect(again.failure(DC, GRADE)).toMatchObject({ kind: 'enum' });
  });

  it('says how much of the stored work has no place in the rows now in force', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: GRADE, value: 'C' }]);
    sheet.deleteRows([PR]);
    const again = loadedSheet(RECORDS.slice(0, 1));
    expect(again.restore(sheet.stored())).toBe(2);
    expect(again.counts).toEqual({ added: 0, changed: 0, deleted: 0 });
  });

  it('drops a stored value that now equals the value in force', () => {
    const sheet = loadedSheet();
    sheet.edit([{ row: GS, column: GRADE, value: 'C' }]);
    const again = loadedSheet(RECORDS.map((record) => (record.Code === 'GS' ? { ...record, Grade: 'C' } : record)));
    again.restore(sheet.stored());
    expect(again.counts.changed).toBe(0);
  });

  it('does not restore until the sheet has loaded', () => {
    const sheet = emptySheet();
    expect(() => sheet.restore({ changed: [], deleted: [], added: [] })).toThrow('still loading');
  });
});
