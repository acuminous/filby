import type { Cell } from '../values';
import { type Found, type Query, type Searched, type Sought, type Target, rewritten, search, searching } from './finding';

export type Loaded = { rows: readonly number[]; cells: readonly (readonly Cell[])[]; lists: readonly boolean[] };

export type Asked = { id: number; load?: Loaded } & ({ kind: 'search'; rows: readonly number[]; veiled: readonly number[]; query: Query } | { kind: 'replace'; targets: readonly Target[]; query: Sought; replacement: string });

export type Answered = { kind: 'started'; id: number } | { kind: 'found'; id: number; found: Found; veiled: boolean } | { kind: 'replaced'; id: number; values: readonly string[] };

const SLICE = 16;
const NONE: readonly Cell[] = [];

function held({ rows, cells, lists }: Loaded): Searched {
  const byRow = new Map(rows.map((row, index) => [row, cells[index] ?? NONE]));
  return { columns: lists.map((list) => ({ list })), cells: (row) => byRow.get(row) ?? NONE };
}

function pause() {
  return new Promise((resolve) => setTimeout(resolve));
}

export function work(post: (answer: Answered) => void) {
  let sheet: Searched = { columns: [], cells: () => NONE };
  let latest = 0;

  return async (asked: Asked) => {
    if (asked.load) sheet = held(asked.load);
    const { id } = asked;
    const searched = sheet;
    latest = id;
    post({ kind: 'started', id });
    if (asked.kind === 'replace') return post({ kind: 'replaced', id, values: rewritten(searched, asked.targets, asked.query, asked.replacement) ?? [] });
    const run = searching(searched, asked.rows, asked.query);
    let until = performance.now() + SLICE;
    let step = run.next();
    while (!step.done) {
      if (performance.now() >= until) {
        await pause();
        if (latest !== id) return;
        until = performance.now() + SLICE;
      }
      step = run.next();
    }
    post({ kind: 'found', id, found: step.value, veiled: asked.veiled.length > 0 && search(searched, asked.veiled, asked.query).codes.length > 0 });
  };
}
