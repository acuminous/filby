import { describe, expect, it } from 'vitest';

import { UNWANTED, fixUnwanted, unwantedIn } from '../../src/workbook/unwanted';

describe('unwanted characters', () => {
  it('finds and removes spaces and tabs at the start or end', () => {
    expect(unwantedIn([[' Devon', 'Devon\t', 'Devon Cliffs']])).toEqual({ edges: 2, invisible: 0, typographic: 0 });
    expect(fixUnwanted([['  Devon Cliffs \t']], ['edges'])).toEqual([['Devon Cliffs']]);
  });

  it('finds invisible characters, replaces a non-breaking space with a space and removes the rest', () => {
    expect(unwantedIn([['Devon\u00A0Cliffs', 'De\u200Bvon', 'De\u0007von', 'Devon']])).toEqual({ edges: 0, invisible: 3, typographic: 0 });
    expect(fixUnwanted([['Devon\u00A0Cliffs', 'De\u200Bvon\uFEFF', 'De\u0007von']], ['invisible'])).toEqual([['Devon Cliffs', 'Devon', 'Devon']]);
  });

  it('finds typographic characters and replaces each with the plain character', () => {
    expect(unwantedIn([['\u2018Devon\u2019', '\u201CCliffs\u201D', '2026\u20132027', 'wait\u2026', 'plain "text" - ...']])).toEqual({ edges: 0, invisible: 0, typographic: 4 });
    expect(fixUnwanted([['\u2018Devon\u2019', '\u201CCliffs\u201D', '2026\u20132027 \u2014 all', 'wait\u2026']], ['typographic'])).toEqual([["'Devon'", '"Cliffs"', '2026-2027 - all', 'wait...']]);
  });

  it('does not count a line break inside a cell, or remove one', () => {
    expect(unwantedIn([['line one\nline two\n']])).toEqual({ edges: 0, invisible: 0, typographic: 0 });
    expect(fixUnwanted([[' line one\nline two\n']], ['edges', 'invisible', 'typographic'])).toEqual([['line one\nline two\n']]);
  });

  it('leaves the joiners inside an emoji or a word alone', () => {
    const family = '\u{1F468}\u200D\u{1F469}\u200D\u{1F467}';
    const persian = '\u0645\u06CC\u200C\u062E\u0648\u0627\u0647\u0645';
    expect(unwantedIn([[family, persian]])).toEqual({ edges: 0, invisible: 0, typographic: 0 });
    expect(fixUnwanted([[family, persian]], ['invisible'])).toEqual([[family, persian]]);
  });

  it('counts a cell once for each class found in it', () => {
    expect(unwantedIn([[' \u201CDevon\u201D\u00A0\u00A0'], ['Devon']])).toEqual({ edges: 1, invisible: 1, typographic: 1 });
  });

  it('fixes only the classes chosen', () => {
    expect(fixUnwanted([[' \u201CDevon\u201D ']], ['edges'])).toEqual([['\u201CDevon\u201D']]);
    expect(fixUnwanted([[' \u201CDevon\u201D ']], [])).toEqual([[' \u201CDevon\u201D ']]);
  });

  it('removes a space left at the end by a non-breaking space when both classes are fixed', () => {
    expect(fixUnwanted([['Devon\u00A0']], ['edges', 'invisible'])).toEqual([['Devon']]);
  });

  it('names each class once', () => {
    expect(UNWANTED.map(({ id }) => id).sort()).toEqual(['edges', 'invisible', 'typographic']);
  });
});
