import type { Sheet } from './sheet';
import type { Cell, Column } from './values';

export type Suggested = { options: string[]; more: number };

export type Suggest = (text: string) => Suggested | undefined;

type Source = Pick<Sheet, 'columns' | 'keyCount' | 'rows' | 'value' | 'version'>;

type Entry = { value: string; lower: string; count: number };

type Narrowed = { lower: string; entries: readonly Entry[] };

type Answer = { text: string; own: Cell; found: Suggested | undefined };

const SHOWN = 5;

const TEXT = /^(text|citext|varchar|character varying|char|character|bpchar)\b/i;
const ORDER = new Intl.Collator('en');
const held = new WeakMap<Source, { version: number; column: number; index: Index }>();

function alphabetical(a: string, b: string) {
  return ORDER.compare(a, b) || (a < b ? -1 : a > b ? 1 : 0);
}

function suggests(column: Column, keyCount: number) {
  return TEXT.test(column.field.type) && !column.list && !column.allowed && !(column.key && keyCount === 1);
}

export function suggestionsFor(sheet: Source, row: number, column: number): Suggest | undefined {
  const declared = sheet.columns[column];
  if (!declared || !suggests(declared, sheet.keyCount)) return undefined;
  return (text) => indexOf(sheet, column).offer(text, sheet.value(row, column));
}

function indexOf(sheet: Source, column: number) {
  const kept = held.get(sheet);
  if (kept && kept.version === sheet.version && kept.column === column) return kept.index;
  const index = new Index(sheet, column);
  held.set(sheet, { version: sheet.version, column, index });
  return index;
}

class Index {
  #sheet: Source;
  #column: number;
  #entries: Entry[] | undefined;
  #narrowed: Narrowed | undefined;
  #answer: Answer | undefined;

  constructor(sheet: Source, column: number) {
    this.#sheet = sheet;
    this.#column = column;
  }

  offer(text: string, own: Cell): Suggested | undefined {
    if (text === '' || text === own) return undefined;
    const answer = this.#answer;
    if (answer && answer.text === text && answer.own === own) return answer.found;
    const found = first(this.#matching(text.toLowerCase()), text, own);
    this.#answer = { text, own, found };
    return found;
  }

  #matching(lower: string) {
    const last = this.#narrowed;
    if (last?.lower === lower) return last.entries;
    const within = last && lower.startsWith(last.lower) ? last.entries : this.#every();
    const entries = within.filter((entry) => entry.lower.startsWith(lower));
    this.#narrowed = { lower, entries };
    return entries;
  }

  #every() {
    if (this.#entries) return this.#entries;
    const entries = new Map<string, Entry>();
    for (const row of this.#sheet.rows) {
      const value = this.#sheet.value(row, this.#column);
      if (value === null) continue;
      const entry = entries.get(value);
      if (entry) entry.count++;
      else entries.set(value, { value, lower: value.toLowerCase(), count: 1 });
    }
    this.#entries = [...entries.values()];
    return this.#entries;
  }
}

function first(entries: readonly Entry[], text: string, own: Cell): Suggested | undefined {
  const options: string[] = [];
  let total = 0;
  for (const { value, count } of entries) {
    if (value === text || (value === own && count === 1)) continue;
    total++;
    const last = options[SHOWN - 1];
    if (last !== undefined && alphabetical(value, last) >= 0) continue;
    let at = Math.min(options.length, SHOWN - 1);
    while (at > 0 && alphabetical(value, options[at - 1] as string) < 0) at--;
    options.splice(at, 0, value);
    if (options.length > SHOWN) options.pop();
  }
  return total === 0 ? undefined : { options, more: total - options.length };
}
