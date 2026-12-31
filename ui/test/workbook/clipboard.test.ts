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
    expect(parseClipboard('6" pitch\t"')).toEqual([['6" pitch', '"']]);
  });

  it('keeps the quotes of a cell that starts with one the spreadsheet did not add', () => {
    expect(parseClipboard('"Lodge" bar\tnext\n"unfinished\tnext\nlast')).toEqual([
      ['"Lodge" bar', 'next'],
      ['"unfinished', 'next'],
      ['last'],
    ]);
  });

  it('takes one line break at the end as the spreadsheet\'s, so a last row of one blank cell needs a second', () => {
    expect(parseClipboard('DC\n')).toEqual([['DC']]);
    expect(parseClipboard('DC\n\n')).toEqual([['DC'], ['']]);
    expect(parseClipboard('DC\t1\n\t')).toEqual([
      ['DC', '1'],
      ['', ''],
    ]);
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

  it('quotes a cell that holds a tab or a line break, or that starts with a quote', () => {
    expect(formatClipboard([['a\tb', 'line one\nline two', '"hello" she said', 'plain']])).toBe('"a\tb"\t"line one\nline two"\t"""hello"" she said"\tplain');
    expect(parseClipboard('"a\tb"\t"line one\nline two"\t"""hello"" she said"\tplain')).toEqual([['a\tb', 'line one\nline two', '"hello" she said', 'plain']]);
  });

  it('leaves a quote inside a cell as it is, so that a list is written as PostgreSQL writes an array', () => {
    expect(formatClipboard([['say "hello"', '{sea,"a,b"}', '6" pitch']])).toBe('say "hello"\t{sea,"a,b"}\t6" pitch');
    expect(parseClipboard('say "hello"\t{sea,"a,b"}\t6" pitch')).toEqual([['say "hello"', '{sea,"a,b"}', '6" pitch']]);
  });

  it('ends with a line break when the last row is one blank cell, so that the row is read back', () => {
    expect(formatClipboard([['DC'], [null]])).toBe('DC\n\n');
    expect(parseClipboard(formatClipboard([['DC'], [null]]))).toEqual([['DC'], ['']]);
    expect(formatClipboard([[null]])).toBe('\n');
    expect(parseClipboard(formatClipboard([[null]]))).toEqual([['']]);
    expect(formatClipboard([])).toBe('');
    expect(formatClipboard([['DC'], ['GS']])).toBe('DC\nGS');
  });

  it('writes what it reads', () => {
    const rows = [
      ['a\tb', 'one\ntwo', '"quoted"', ''],
      ['', '{"a":"b"}', "it's", 'x'],
    ];
    expect(parseClipboard(formatClipboard(rows))).toEqual(rows);
  });
});

describe('what a spreadsheet puts on the clipboard', () => {
  const RANGE = [
    ['Devon Cliffs', 'Sandy Bay, Exmouth', ''],
    ['The "Lodge" bar', 'Line one\nLine two', ''],
    ['Says "hi"\ntwice', '6" pitch', ''],
  ];

  it('reads a range as Excel on Windows writes it', () => {
    expect(parseClipboard(EXCEL_WINDOWS)).toEqual(RANGE);
  });

  it('reads the same range with carriage returns between the rows', () => {
    expect(parseClipboard(CARRIAGE_RETURNS)).toEqual(RANGE);
  });

  it('reads a range as Google Sheets writes it', () => {
    expect(parseClipboard(GOOGLE_SHEETS)).toEqual(RANGE);
  });

  it('writes the range so that it reads back the same', () => {
    expect(parseClipboard(formatClipboard(RANGE))).toEqual(RANGE);
  });
});

const EXCEL_WINDOWS = 'Devon Cliffs\tSandy Bay, Exmouth\t\r\nThe "Lodge" bar\t"Line one\nLine two"\t\r\n"Says ""hi""\ntwice"\t6" pitch\t\r\n';
const CARRIAGE_RETURNS = 'Devon Cliffs\tSandy Bay, Exmouth\t\rThe "Lodge" bar\t"Line one\nLine two"\t\r"Says ""hi""\ntwice"\t6" pitch\t\r';
const GOOGLE_SHEETS = 'Devon Cliffs\tSandy Bay, Exmouth\t\nThe "Lodge" bar\t"Line one\nLine two"\t\n"Says ""hi""\ntwice"\t6" pitch\t';
