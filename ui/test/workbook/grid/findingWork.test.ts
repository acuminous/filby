import { afterEach, describe, expect, it, vi } from 'vitest';

import { type Answered, type Loaded, work } from '../../../src/workbook/grid/findingWork';

const [CODE, NAME, TAGS] = [0, 1, 2];
const EVERY = [CODE, NAME, TAGS];
const LOAD: Loaded = {
  rows: [0, 1, 2, -1],
  cells: [
    ['DC', 'Devon Cliffs', '{sea,cliff}'],
    ['GS', 'Golden Sands', null],
    ['PR', 'Primrose Valley (Sands)', '{sands}'],
    ['NEW', 'Sandy Lane', null],
  ],
  lists: [false, false, true],
};
const pattern = (text: string, columns = EVERY) => ({ text, columns, matchCase: true, kind: 'regex' as const });

function working() {
  const answers: Answered[] = [];
  return { answers, handle: work((answer) => answers.push(answer)) };
}

afterEach(() => vi.restoreAllMocks());

describe('the work of finding, away from the page', () => {
  it('says that it has started, then gives the matches in the rows it was asked for, by the cells it was given', async () => {
    const { answers, handle } = working();
    await handle({ kind: 'search', id: 1, load: LOAD, rows: [2, -1, 1], veiled: [], query: pattern('^Sand|[Ss]ands$') });
    expect(answers).toEqual([
      { kind: 'started', id: 1 },
      { kind: 'found', id: 1, found: { codes: [0 * 3 + TAGS, 1 * 3 + NAME, 2 * 3 + NAME], width: 3 }, veiled: false },
    ]);
  });

  it('keeps the cells it was given for the searches that follow, until it is given others', async () => {
    const { answers, handle } = working();
    await handle({ kind: 'search', id: 1, load: LOAD, rows: [0, 1], veiled: [], query: pattern('Golden') });
    await handle({ kind: 'search', id: 2, rows: [0, 1], veiled: [], query: pattern('Devon') });
    await handle({ kind: 'search', id: 3, load: { ...LOAD, cells: [['DC', 'Dorset Cliffs', null], ...LOAD.cells.slice(1)] }, rows: [0, 1], veiled: [], query: pattern('Devon') });
    expect(answers.flatMap((answer) => (answer.kind === 'found' ? [answer.found.codes] : []))).toEqual([[1 * 3 + NAME], [NAME], []]);
  });

  it('says whether a row that is not shown holds a match', async () => {
    const { answers, handle } = working();
    await handle({ kind: 'search', id: 1, load: LOAD, rows: [0, 2], veiled: [1], query: pattern('Golden') });
    await handle({ kind: 'search', id: 2, rows: [0, 2], veiled: [1], query: pattern('Devon') });
    expect(answers.flatMap((answer) => (answer.kind === 'found' ? [[answer.found.codes, answer.veiled]] : []))).toEqual([
      [[], true],
      [[NAME], false],
    ]);
  });

  it('gives the text each cell would hold after a replacement, and changes nothing itself', async () => {
    const { answers, handle } = working();
    await handle({ kind: 'replace', id: 1, load: LOAD, targets: [{ row: 1, column: NAME }, { row: 0, column: TAGS }], query: pattern('^(\\w)(\\w+)'), replacement: '$2$1' });
    await handle({ kind: 'search', id: 2, rows: [1], veiled: [], query: pattern('Golden') });
    expect(answers.at(1)).toEqual({ kind: 'replaced', id: 1, values: ['oldenG Sands', '{eas,liffc}'] });
    expect(answers.at(-1)).toMatchObject({ found: { codes: [NAME] } });
  });

  it('gives up a search when a later one arrives while it pauses, and answers only the later one', async () => {
    const { answers, handle } = working();
    let now = 0;
    vi.spyOn(performance, 'now').mockImplementation(() => (now += 20));
    const first = handle({ kind: 'search', id: 1, load: LOAD, rows: [0, 1, 2, -1], veiled: [], query: pattern('Sands') });
    const second = handle({ kind: 'search', id: 2, rows: [1], veiled: [], query: pattern('Golden') });
    await Promise.all([first, second]);
    expect(answers).toEqual([
      { kind: 'started', id: 1 },
      { kind: 'started', id: 2 },
      { kind: 'found', id: 2, found: { codes: [NAME], width: 3 }, veiled: false },
    ]);
  });
});
