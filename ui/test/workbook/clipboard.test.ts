import { describe, expect, it } from 'vitest';

import { formatClipboard, parseClipboard } from '../../src/workbook/clipboard';

describe('parseClipboard', () => {
  it('reads tabs between cells and line breaks between rows', () => {
    expect(parseClipboard('DC\tDevon Cliffs\nGS\tGolden Sands')).toEqual([
      ['DC', 'Devon Cliffs'],
      ['GS', 'Golden Sands'],
    ]);
  });

  it('reads the line endings of Windows and the line break a spreadsheet adds at the end', () => {
    expect(parseClipboard('DC\t1\r\nGS\t2\r\n')).toEqual([
      ['DC', '1'],
      ['GS', '2'],
    ]);
  });

  it('reads a quoted cell that holds a tab, a line break or a quote', () => {
    expect(parseClipboard('"a\tb"\t"line one\nline two"\t"say ""hello"""\nnext\t\t')).toEqual([
      ['a\tb', 'line one\nline two', 'say "hello"'],
      ['next', '', ''],
    ]);
  });

  it('keeps a quote that does not start a cell', () => {
    expect(parseClipboard('6" pitch\t"')).toEqual([['6" pitch', '']]);
  });

  it('reads blank cells', () => {
    expect(parseClipboard('\t\n\t')).toEqual([
      ['', ''],
      ['', ''],
    ]);
    expect(parseClipboard('')).toEqual([['']]);
  });
});

describe('formatClipboard', () => {
  it('writes tabs between cells and line breaks between rows, with NULL as blank', () => {
    expect(
      formatClipboard([
        ['DC', null, 'Devon'],
        ['GS', '2', null],
      ]),
    ).toBe('DC\t\tDevon\nGS\t2\t');
  });

  it('quotes a cell that holds a tab, a line break or a quote', () => {
    expect(formatClipboard([['a\tb', 'line one\nline two', 'say "hello"', 'plain']])).toBe('"a\tb"\t"line one\nline two"\t"say ""hello"""\tplain');
  });

  it('writes what it reads', () => {
    const rows = [
      ['a\tb', 'one\ntwo', '"quoted"', ''],
      ['', '{"a":"b"}', "it's", 'x'],
    ];
    expect(parseClipboard(formatClipboard(rows))).toEqual(rows);
  });
});
