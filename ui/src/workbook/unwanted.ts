export type UnwantedClass = 'edges' | 'invisible' | 'typographic';

export type Unwanted = { id: UnwantedClass; found: (text: string) => boolean; fix: (text: string) => string };

const EDGES = /^[ \t]+|[ \t]+$/g;
const UNBROKEN_SPACES = /[\u00A0\u2007\u202F]/g;
const UNSEEN = /(?![\t\n\r])[\p{Cc}\u00AD\u200B\u2028\u2029\u2060\uFEFF]/gu;
const PLAIN: Record<string, string> = {
  '\u2018': "'",
  '\u2019': "'",
  '\u201A': "'",
  '\u201B': "'",
  '\u201C': '"',
  '\u201D': '"',
  '\u201E': '"',
  '\u201F': '"',
  '\u2010': '-',
  '\u2011': '-',
  '\u2012': '-',
  '\u2013': '-',
  '\u2014': '-',
  '\u2015': '-',
  '\u2212': '-',
  '\u2026': '...',
};
const TYPOGRAPHIC = new RegExp(`[${Object.keys(PLAIN).join('')}]`, 'g');

const matches = (pattern: RegExp, text: string) => text.search(pattern) !== -1;

export const UNWANTED: readonly Unwanted[] = [
  {
    id: 'invisible',
    found: (text) => matches(UNBROKEN_SPACES, text) || matches(UNSEEN, text),
    fix: (text) => text.replace(UNBROKEN_SPACES, ' ').replace(UNSEEN, ''),
  },
  {
    id: 'typographic',
    found: (text) => matches(TYPOGRAPHIC, text),
    fix: (text) => text.replace(TYPOGRAPHIC, (char) => PLAIN[char] ?? char),
  },
  {
    id: 'edges',
    found: (text) => matches(EDGES, text),
    fix: (text) => text.replace(EDGES, ''),
  },
];

export function unwantedIn(block: readonly (readonly string[])[]): Record<UnwantedClass, number> {
  const counts = { edges: 0, invisible: 0, typographic: 0 };
  for (const row of block) for (const cell of row) for (const { id, found } of UNWANTED) if (found(cell)) counts[id]++;
  return counts;
}

export function fixUnwanted(block: readonly (readonly string[])[], classes: readonly UnwantedClass[]): string[][] {
  const fixes = UNWANTED.filter(({ id }) => classes.includes(id));
  return block.map((row) => row.map((cell) => fixes.reduce((text, { fix }) => fix(text), cell)));
}
