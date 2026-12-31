import { afterEach, describe, expect, it, vi } from 'vitest';

import { findingFor } from '../../../src/workbook/grid/editing';
import { NOTHING, beside, columnsOf, foundIn, indexOf, matchAt, readable, replace, search, searching } from '../../../src/workbook/grid/finding';
import { CODE, DETAILS, GRADE, NAME, OPEN, PRICE, SEASON, TAGS, loadedSheet } from '../fixtures';

const [DC, GS, PR, RP] = [0, 1, 2, 3];
const PARKS = [
  { Code: 'DC', Season: 2026, Name: 'Devon Cliffs', Grade: 'A', Price: '10.50', Details: { pool: true }, Tags: ['sea', 'cliff'] },
  { Code: 'GS', Season: 2026, Name: 'Golden Sands', Grade: 'B', Price: '8.00' },
  { Code: 'PR', Season: 2026, Name: 'Primrose Valley (Sands)', Grade: 'A' },
  { Code: 'RP', Season: 2026, Name: 'Rockley Park', Grade: 'C', Tags: ['sands'] },
];

const pressed = (key: string, held: Partial<KeyboardEvent> = {}) => ({ key, shiftKey: false, metaKey: false, ctrlKey: false, altKey: false, ...held });

const EVERY = [CODE, SEASON, NAME, GRADE, PRICE, OPEN, DETAILS, TAGS];
const anyCase = (text: string, column?: number) => ({ text, columns: column === undefined ? EVERY : [column], matchCase: false });

function matches(sheet: ReturnType<typeof loadedSheet>, text: string, column?: number, rows = sheet.rows) {
  const found = search(sheet, rows, anyCase(text, column));
  return found.codes.map((_, index) => matchAt(found, index)).map((match) => `${match?.position}:${match?.column}`);
}

describe('a search', () => {
  it('finds the text anywhere in a cell of any column, whatever its case, row by row', () => {
    expect(matches(loadedSheet(PARKS), 'sands')).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
  });

  it('looks in one column when it is given one', () => {
    expect(matches(loadedSheet(PARKS), 'sands', NAME)).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`]);
  });

  it('looks in the columns it is given and in no other, in the order of the sheet however they are listed', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, { text: 'a', columns: [TAGS, GRADE, TAGS], matchCase: false });
    expect(found.codes.map((_, index) => matchAt(found, index)).map((match) => `${match?.position}:${match?.column}`)).toEqual([`${DC}:${GRADE}`, `${DC}:${TAGS}`, `${PR}:${GRADE}`, `${RP}:${TAGS}`]);
    expect(search(sheet, sheet.rows, { text: 'a', columns: [], matchCase: false }).codes).toEqual([]);
  });

  it('finds only text in the case it is given when it must match case', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, { text: 'Sands', columns: EVERY, matchCase: true });
    expect(found.codes.map((_, index) => matchAt(found, index)).map((match) => `${match?.position}:${match?.column}`)).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`]);
    expect(search(sheet, sheet.rows, { text: 'sands', columns: [GRADE, NAME], matchCase: true }).codes).toEqual([]);
    expect(search(sheet, sheet.rows, { text: 'a', columns: [GRADE], matchCase: true }).codes).toEqual([]);
  });

  it('says which columns hold a match', () => {
    const sheet = loadedSheet(PARKS);
    expect([...columnsOf(search(sheet, sheet.rows, anyCase('sands')))]).toEqual([NAME, TAGS]);
    expect([...columnsOf(NOTHING)]).toEqual([]);
  });

  it('reads the text as it is written and not as a pattern', () => {
    const sheet = loadedSheet(PARKS);
    expect(matches(sheet, '(sands)')).toEqual([`${PR}:${NAME}`]);
    expect(matches(sheet, '10.5')).toEqual([`${DC}:${PRICE}`]);
    expect(matches(sheet, '.')).toEqual([`${DC}:${PRICE}`, `${GS}:${PRICE}`]);
  });

  it('finds what she has typed over a value in force, and no longer the value in force', () => {
    const sheet = loadedSheet(PARKS);
    sheet.edit([{ row: GS, column: NAME, value: 'Golden Beach' }]);
    expect(matches(sheet, 'sands', NAME)).toEqual([`${PR}:${NAME}`]);
    expect(matches(sheet, 'beach')).toEqual([`${GS}:${NAME}`]);
  });

  it('finds text inside JSON as the sheet shows it', () => {
    const sheet = loadedSheet(PARKS);
    expect(matches(sheet, '"pool":true')).toEqual([`${DC}:${DETAILS}`]);
  });

  it('finds text inside a value of a list, and never across two values or in what is written round them', () => {
    const sheet = loadedSheet(PARKS);
    sheet.edit([{ row: GS, column: TAGS, value: '{"sea, cliff",NULL,"say \\"hi\\""}' }]);
    expect(matches(sheet, 'cliff')).toEqual([`${DC}:${NAME}`, `${DC}:${TAGS}`, `${GS}:${TAGS}`]);
    expect(matches(sheet, 'sea, cliff')).toEqual([`${GS}:${TAGS}`]);
    expect(matches(sheet, 'sea,cliff')).toEqual([]);
    expect(matches(sheet, 'say "hi"')).toEqual([`${GS}:${TAGS}`]);
    expect(matches(sheet, 'null')).toEqual([]);
    expect(matches(sheet, '{', TAGS)).toEqual([]);
  });

  it('finds nothing in a blank cell, and nothing for no text', () => {
    const sheet = loadedSheet(PARKS);
    expect(matches(sheet, 'null')).toEqual([]);
    expect(matches(sheet, '')).toEqual([]);
  });

  it('counts positions in the rows it is given', () => {
    const sheet = loadedSheet(PARKS);
    sheet.edit([{ row: RP, column: GRADE, value: 'B' }]);
    expect(matches(sheet, 'sands', undefined, sheet.changedRows())).toEqual([`0:${TAGS}`]);
  });

  it('pauses between runs of rows, and finds the same in the end', () => {
    const sheet = loadedSheet(Array.from({ length: 1000 }, (_, index) => ({ Code: `P${index}`, Season: 2026, Name: index % 2 ? 'Odd' : 'Even' })));
    const run = searching(sheet, sheet.rows, anyCase('odd'));
    let pauses = 0;
    let step = run.next();
    while (!step.done) {
      pauses++;
      step = run.next();
    }
    expect(pauses).toBeGreaterThan(1);
    expect(step.value.codes).toHaveLength(500);
    expect(step.value).toEqual(search(sheet, sheet.rows, anyCase('odd')));
  });
});

describe('the matches', () => {
  const sheet = loadedSheet(PARKS);
  const found = search(sheet, sheet.rows, anyCase('sands'));

  it('number the cell she is on, or give -1 when it is not a match', () => {
    expect(indexOf(found, { position: PR, column: NAME })).toBe(1);
    expect(indexOf(found, { position: PR, column: GRADE })).toBe(-1);
    expect(indexOf(NOTHING, { position: 0, column: 0 })).toBe(-1);
  });

  it('give the next match after the cell she is on, and go round to the first', () => {
    expect(beside(found, { position: DC, column: CODE }, 1)).toBe(0);
    expect(beside(found, { position: GS, column: NAME }, 1)).toBe(1);
    expect(beside(found, { position: PR, column: GRADE }, 1)).toBe(2);
    expect(beside(found, { position: RP, column: TAGS }, 1)).toBe(0);
  });

  it('give the match before the cell she is on, and go round to the last', () => {
    expect(beside(found, { position: RP, column: TAGS }, -1)).toBe(1);
    expect(beside(found, { position: PR, column: GRADE }, -1)).toBe(1);
    expect(beside(found, { position: GS, column: NAME }, -1)).toBe(2);
    expect(beside(found, { position: DC, column: CODE }, -1)).toBe(2);
  });

  it('give no match to go to when there are none', () => {
    expect(beside(NOTHING, { position: 0, column: 0 }, 1)).toBe(-1);
    expect(matchAt(NOTHING, -1)).toBeUndefined();
  });

  it('give those in a run of rows, for the rows on screen', () => {
    expect([...foundIn(found, GS, RP)]).toEqual([GS * found.width + NAME, PR * found.width + NAME]);
    expect([...foundIn(found, DC, GS)]).toEqual([]);
  });
});

describe('a replacement', () => {
  it('changes each occurrence in the matched cells, in one step that one undo reverses', () => {
    const sheet = loadedSheet([...PARKS, { Code: 'SS', Season: 2026, Name: 'Sands by the sands' }]);
    const found = search(sheet, sheet.rows, anyCase('sands', NAME));
    expect(replace(sheet, sheet.rows, found, found.codes.keys(), { text: 'sands', matchCase: false }, 'Bay')).toEqual({ cells: 3, written: 3, columns: [NAME] });
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(4, NAME)]).toEqual(['Golden Bay', 'Primrose Valley (Bay)', 'Bay by the Bay']);
    sheet.undo();
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(4, NAME)]).toEqual(['Golden Sands', 'Primrose Valley (Sands)', 'Sands by the sands']);
    expect(sheet.canUndo).toBe(false);
  });

  it('leaves an occurrence in another case alone when it must match case, in a cell it changes', () => {
    const sheet = loadedSheet([...PARKS, { Code: 'SS', Season: 2026, Name: 'Sands by the sands' }]);
    const query = { text: 'Sands', columns: EVERY, matchCase: true };
    const found = search(sheet, sheet.rows, query);
    expect(replace(sheet, sheet.rows, found, found.codes.keys(), query, 'Bay')).toMatchObject({ cells: 3, written: 3 });
    expect([sheet.value(GS, NAME), sheet.value(4, NAME), sheet.value(RP, TAGS)]).toEqual(['Golden Bay', 'Bay by the sands', '{sands}']);
  });

  it('changes only the matches it is asked to', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, anyCase('sands'));
    expect(replace(sheet, sheet.rows, found, [1], { text: 'sands', matchCase: false }, 'Bay')).toEqual({ cells: 1, written: 1, columns: [NAME] });
    expect([sheet.value(GS, NAME), sheet.value(PR, NAME)]).toEqual(['Golden Sands', 'Primrose Valley (Bay)']);
  });

  it('writes the replacement as it is typed, whatever it holds', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, anyCase('cliffs'));
    replace(sheet, sheet.rows, found, found.codes.keys(), { text: 'cliffs', matchCase: false }, '$& $1 Cliffs');
    expect(sheet.value(DC, NAME)).toBe('Devon $& $1 Cliffs');
  });

  it('leaves the key of a row in force and a deleted row alone, and counts them', () => {
    const sheet = loadedSheet(PARKS);
    sheet.deleteRows([PR]);
    const found = search(sheet, sheet.rows, anyCase('s'));
    const done = replace(sheet, sheet.rows, found, found.codes.keys(), { text: 's', matchCase: false }, 'z');
    expect(done).toEqual({ cells: 6, written: 4, columns: [NAME, TAGS] });
    expect([sheet.value(GS, CODE), sheet.value(GS, NAME), sheet.value(PR, NAME), sheet.value(DC, TAGS)]).toEqual(['GS', 'Golden zandz', 'Primrose Valley (Sands)', '{zea,cliff}']);
  });

  it('replaces inside each value of a list and writes the list again', () => {
    const sheet = loadedSheet(PARKS);
    sheet.edit([{ row: GS, column: TAGS, value: '{"sea view",NULL,sea}' }]);
    const found = search(sheet, sheet.rows, anyCase('sea', TAGS));
    const done = replace(sheet, sheet.rows, found, found.codes.keys(), { text: 'sea', matchCase: false }, 'a, b');
    expect(done).toMatchObject({ cells: 2, written: 2 });
    expect([sheet.value(DC, TAGS), sheet.value(GS, TAGS)]).toEqual(['{"a, b",cliff}', '{"a, b view",NULL,"a, b"}']);
  });

  it('changes the key of a row she added', () => {
    const sheet = loadedSheet(PARKS);
    const [row] = sheet.addRows(null).added as [number];
    sheet.edit([{ row, column: CODE, value: 'GS2' }]);
    const found = search(sheet, sheet.rows, anyCase('gs', CODE));
    expect(replace(sheet, sheet.rows, found, found.codes.keys(), { text: 'gs', matchCase: false }, 'XX')).toMatchObject({ cells: 2, written: 1 });
    expect(sheet.value(row, CODE)).toBe('XX2');
  });

  it('is refused for a cell where it gives a value outside the list of an enum, and takes the spelling the enum declares', () => {
    const sheet = loadedSheet(PARKS);
    const outside = search(sheet, sheet.rows, anyCase('a', GRADE));
    expect(replace(sheet, sheet.rows, outside, outside.codes.keys(), { text: 'a', matchCase: false }, 'Z')).toEqual({ cells: 2, written: 0, columns: [] });
    expect(sheet.value(DC, GRADE)).toBe('A');
    const inside = search(sheet, sheet.rows, anyCase('a', GRADE));
    expect(replace(sheet, sheet.rows, inside, inside.codes.keys(), { text: 'a', matchCase: false }, 'c')).toEqual({ cells: 2, written: 2, columns: [GRADE] });
    expect([sheet.value(DC, GRADE), sheet.value(PR, GRADE)]).toEqual(['C', 'C']);
  });

  it('is refused for a cell where it leaves JSON that cannot be read', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, anyCase('true}'));
    expect(replace(sheet, sheet.rows, found, found.codes.keys(), { text: 'true}', matchCase: false }, 'true')).toEqual({ cells: 1, written: 0, columns: [] });
    expect(sheet.value(DC, DETAILS)).toBe('{"pool":true}');
  });

  it('leaves a cell blank when nothing is left of its value', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, anyCase('8.00'));
    replace(sheet, sheet.rows, found, found.codes.keys(), { text: '8.00', matchCase: false }, '');
    expect(sheet.value(GS, PRICE)).toBeNull();
  });
});

describe('a search for a regular expression', () => {
  const pattern = (text: string, column?: number, matchCase = false) => ({ ...anyCase(text, column), matchCase, kind: 'regex' as const });
  const cells = (sheet: ReturnType<typeof loadedSheet>, query: ReturnType<typeof pattern>) => {
    const found = search(sheet, sheet.rows, query);
    return found.codes.map((_, index) => matchAt(found, index)).map((match) => `${match?.position}:${match?.column}`);
  };

  it('reads the text as a pattern', () => {
    const sheet = loadedSheet(PARKS);
    expect(cells(sheet, pattern('^(Golden|Rockley)'))).toEqual([`${GS}:${NAME}`, `${RP}:${NAME}`]);
    expect(cells(sheet, pattern('\\d+\\.\\d\\d$'))).toEqual([`${DC}:${PRICE}`, `${GS}:${PRICE}`]);
    expect(cells(sheet, pattern('(sands)'))).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
  });

  it('matches the case of the pattern when it must match case', () => {
    const sheet = loadedSheet(PARKS);
    expect(cells(sheet, pattern('s[a-z]+s', undefined, true))).toEqual([`${RP}:${TAGS}`]);
    expect(cells(sheet, pattern('s[a-z]+s'))).toEqual([`${GS}:${NAME}`, `${PR}:${NAME}`, `${RP}:${TAGS}`]);
  });

  it('reads each value of a list by itself, so the start and the end are those of a value', () => {
    const sheet = loadedSheet(PARKS);
    expect(cells(sheet, pattern('^cliff$'))).toEqual([`${DC}:${TAGS}`]);
    expect(cells(sheet, pattern('sea.*cliff'))).toEqual([]);
    expect(cells(sheet, pattern('^\\{', TAGS))).toEqual([]);
  });

  it('finds nothing for a pattern that cannot be read, and says that it cannot', () => {
    const sheet = loadedSheet(PARKS);
    expect(cells(sheet, pattern('(sands'))).toEqual([]);
    expect(cells(sheet, pattern('[a-'))).toEqual([]);
    expect(readable({ text: '(sands', kind: 'regex' })).toBe(false);
    expect(readable({ text: '(sands)', kind: 'regex' })).toBe(true);
    expect(readable({ text: '(sands', kind: 'text' })).toBe(true);
    expect(readable({ text: '(sands' })).toBe(true);
  });

  it('finds no cell for a match of nothing, and only the cells where the pattern matches some text', () => {
    const sheet = loadedSheet(PARKS);
    expect(cells(sheet, pattern('^'))).toEqual([]);
    expect(cells(sheet, pattern('$'))).toEqual([]);
    expect(cells(sheet, pattern('x*'))).toEqual([]);
    expect(cells(sheet, pattern('\\b'))).toEqual([]);
    expect(cells(sheet, pattern('k*', NAME))).toEqual([`${RP}:${NAME}`]);
    expect(cells(sheet, pattern('C*', CODE, true))).toEqual([`${DC}:${CODE}`]);
  });

  it('finds the same cells each time it runs', () => {
    const sheet = loadedSheet(PARKS);
    const query = pattern('a', NAME);
    expect(cells(sheet, query)).toEqual(cells(sheet, query));
    expect(cells(sheet, query)).toHaveLength(3);
  });
});

describe('a search for a regular expression that takes too long', () => {
  const ticking = (step: number) => {
    let now = 0;
    return vi.spyOn(performance, 'now').mockImplementation(() => (now += step));
  };

  afterEach(() => vi.restoreAllMocks());

  it('pauses after every row, so that the page can answer between them', () => {
    const sheet = loadedSheet(PARKS);
    const run = searching(sheet, sheet.rows, { ...anyCase('sands'), kind: 'regex' });
    let pauses = 0;
    while (!run.next().done) pauses++;
    expect(pauses).toBe(PARKS.length);
  });

  it('is given up once it has worked for two seconds, and finds nothing', () => {
    const sheet = loadedSheet(PARKS);
    ticking(800);
    expect(search(sheet, sheet.rows, { ...anyCase('sands'), kind: 'regex' })).toEqual({ codes: [], width: sheet.columns.length, abandoned: true });
  });

  it('is given up part of the way through a row', () => {
    const sheet = loadedSheet(PARKS.slice(0, 1));
    ticking(800);
    const step = searching(sheet, sheet.rows, { ...anyCase('sands'), kind: 'regex' }).next();
    expect(step).toEqual({ done: true, value: { codes: [], width: sheet.columns.length, abandoned: true } });
  });

  it('is not given up for the time the page spends elsewhere between rows', () => {
    const sheet = loadedSheet(PARKS);
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => now);
    const run = searching(sheet, sheet.rows, { ...anyCase('sands'), kind: 'regex' });
    let step = run.next();
    while (!step.done) {
      now += 1_000_000;
      step = run.next();
    }
    expect(step.value.codes).toHaveLength(3);
    expect(step.value.abandoned).toBeUndefined();
  });

  it('never gives up a search for text', () => {
    const sheet = loadedSheet(PARKS);
    ticking(10_000);
    expect(search(sheet, sheet.rows, anyCase('sands')).codes).toHaveLength(3);
  });
});

describe('a replacement for a regular expression', () => {
  const pattern = (text: string, column?: number) => ({ ...anyCase(text, column), kind: 'regex' as const });
  const swapped = (sheet: ReturnType<typeof loadedSheet>, query: ReturnType<typeof pattern>, replacement: string) => {
    const found = search(sheet, sheet.rows, query);
    return replace(sheet, sheet.rows, found, found.codes.keys(), query, replacement);
  };

  it('changes each stretch of text the pattern matches', () => {
    const sheet = loadedSheet(PARKS);
    expect(swapped(sheet, pattern('[aeiou]+', NAME), '_')).toMatchObject({ cells: 4, written: 4 });
    expect([sheet.value(DC, NAME), sheet.value(GS, NAME)]).toEqual(['D_v_n Cl_ffs', 'G_ld_n S_nds']);
  });

  it('puts what the pattern captured where the replacement refers to it', () => {
    const sheet = loadedSheet(PARKS);
    swapped(sheet, pattern('^(\\w+) (\\w+)$', NAME), '$2, $1');
    expect([sheet.value(DC, NAME), sheet.value(GS, NAME), sheet.value(PR, NAME)]).toEqual(['Cliffs, Devon', 'Sands, Golden', 'Primrose Valley (Sands)']);
  });

  it('puts the whole match for $&, the text before and after it for $` and $\', a dollar for $$, and a named capture for its name', () => {
    const sheet = loadedSheet(PARKS);
    swapped(sheet, pattern('Golden', NAME), '[$&]');
    swapped(sheet, pattern('Rockley', NAME), '$$1');
    swapped(sheet, pattern('(?<first>Devon) (?<second>Cliffs)', NAME), '$<second> $<first> $<third>.');
    swapped(sheet, pattern('y \\(', NAME), "<$`|$'>");
    expect([sheet.value(GS, NAME), sheet.value(RP, NAME), sheet.value(DC, NAME), sheet.value(PR, NAME)]).toEqual(['[Golden] Sands', '$1 Park', 'Cliffs Devon .', 'Primrose Valle<Primrose Valle|Sands)>Sands)']);
  });

  it('leaves a reference to a capture the pattern does not have as it is typed, and reads two digits only when there are that many captures', () => {
    const sheet = loadedSheet(PARKS);
    swapped(sheet, pattern('(Gold)en', NAME), '$1$2$0$10$<n>$');
    swapped(sheet, pattern('(R)(o)(c)(k)(l)(e)(y)( )(P)(a)(r)k', NAME), '$11$10$011$1');
    expect([sheet.value(GS, NAME), sheet.value(RP, NAME)]).toEqual(['Gold$2$0Gold0$<n>$ Sands', 'raR1R']);
  });

  it('puts nothing for a capture that took no part in the match', () => {
    const sheet = loadedSheet(PARKS);
    swapped(sheet, pattern('(Golden)|(Rockley)', NAME), '<$1|$2>');
    expect([sheet.value(GS, NAME), sheet.value(RP, NAME)]).toEqual(['<Golden|> Sands', '<|Rockley> Park']);
  });

  it('changes the text the pattern matches and never the nothing it matches beside it', () => {
    const sheet = loadedSheet(PARKS);
    expect(swapped(sheet, pattern('k*', NAME), '-')).toMatchObject({ cells: 1, written: 1 });
    expect(sheet.value(RP, NAME)).toBe('Roc-ley Par-');
    expect(swapped(sheet, pattern('^', NAME), '-')).toMatchObject({ cells: 0, written: 0 });
    expect(sheet.value(DC, NAME)).toBe('Devon Cliffs');
  });

  it('replaces inside each value of a list', () => {
    const sheet = loadedSheet(PARKS);
    swapped(sheet, pattern('^(.)(.*)$', TAGS), '$2$1');
    expect([sheet.value(DC, TAGS), sheet.value(RP, TAGS)]).toEqual(['{eas,liffc}', '{andss}']);
  });

  it('changes nothing for a pattern that cannot be read', () => {
    const sheet = loadedSheet(PARKS);
    const found = search(sheet, sheet.rows, anyCase('sands'));
    expect(replace(sheet, sheet.rows, found, found.codes.keys(), pattern('(sands'), 'Bay')).toEqual({ cells: 0, written: 0, columns: [] });
    expect(sheet.value(GS, NAME)).toBe('Golden Sands');
  });
});

describe('the keys for find and replace', () => {
  it('are Command with F on macOS and Control with F elsewhere, to find', () => {
    expect(findingFor(pressed('f', { metaKey: true }), true)).toBe('find');
    expect(findingFor(pressed('F', { ctrlKey: true }), false)).toBe('find');
    expect(findingFor(pressed('f', { ctrlKey: true }), true)).toBeUndefined();
    expect(findingFor(pressed('f', { metaKey: true }), false)).toBeUndefined();
  });

  it('are Command with Shift and H on macOS and Control with H elsewhere, to replace', () => {
    expect(findingFor(pressed('H', { metaKey: true, shiftKey: true }), true)).toBe('replace');
    expect(findingFor(pressed('h', { ctrlKey: true }), false)).toBe('replace');
    expect(findingFor(pressed('h', { metaKey: true }), true)).toBeUndefined();
    expect(findingFor(pressed('h', { ctrlKey: true }), true)).toBeUndefined();
    expect(findingFor(pressed('H', { ctrlKey: true, shiftKey: true }), false)).toBeUndefined();
  });

  it('are not a letter typed alone, with Alt, or to find with Shift', () => {
    for (const mac of [true, false]) {
      expect(findingFor(pressed('f'), mac)).toBeUndefined();
      expect(findingFor(pressed('h'), mac)).toBeUndefined();
      expect(findingFor(pressed('F', { metaKey: mac, ctrlKey: !mac, shiftKey: true }), mac)).toBeUndefined();
      expect(findingFor(pressed('f', { metaKey: mac, ctrlKey: !mac, altKey: true }), mac)).toBeUndefined();
      expect(findingFor(pressed('f', { metaKey: true, ctrlKey: true }), mac)).toBeUndefined();
    }
  });
});
