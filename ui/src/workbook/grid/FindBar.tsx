import { ChevronDown, ChevronUp, X } from 'lucide-preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import type { Sheet } from '../sheet';
import { findingFor } from './editing';
import { shortcutFor, written } from './shortcuts';
import { type Found, type Match, type Query, type Replaced, beside, indexOf, matchAt, replace, search, searching } from './finding';

export type Asked = { box: 'find' | 'replace' };

type Props = {
  sheet: Sheet;
  rows: readonly number[];
  version: number;
  at: Match;
  found: Found;
  asked: Asked;
  mac: boolean;
  shown: () => readonly number[];
  onAsk: (box: Asked['box']) => void;
  onList: () => void;
  onFound: (found: Found) => void;
  onGo: (match: Match) => void;
  onReplaced: (replaced: Replaced) => void;
  onClose: () => void;
};

type Held = Query & { rows: readonly number[]; version: number; found: Found };

const ICON = 14;
const BUDGET = 8;
const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

export function FindBar({ sheet, rows, version, at, found, asked, mac, shown, onAsk, onList, onFound, onGo, onReplaced, onClose }: Props) {
  const [text, setText] = useState('');
  const [replacement, setReplacement] = useState('');
  const [whole, setWhole] = useState(true);
  const find = useRef<HTMLInputElement>(null);
  const swap = useRef<HTMLInputElement>(null);
  const held = useRef<Held | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const column = whole ? undefined : at.column;
  const name = sheet.columns[at.column]?.name ?? '';
  const count = found.codes.length;

  const isHeld = (list: readonly number[], at: number, query: Query) => {
    const { current } = held;
    return current !== null && current.rows === list && current.version === at && current.text === query.text && current.column === query.column;
  };

  const settle = (list: readonly number[], at: number, query: Query, next: Found) => {
    clearTimeout(timer.current);
    held.current = { ...query, rows: list, version: at, found: next };
    onFound(next);
    return next;
  };

  const settled = () => {
    const list = shown();
    const query = { text, column };
    return { list, matches: isHeld(list, sheet.version, query) && held.current ? held.current.found : settle(list, sheet.version, query, search(sheet, list, query)) };
  };

  useEffect(() => {
    const query = { text, column };
    if (isHeld(rows, version, query)) return;
    const run = searching(sheet, rows, query);
    const slice = () => {
      const until = performance.now() + BUDGET;
      for (;;) {
        const step = run.next();
        if (step.done) return void settle(rows, version, query, step.value);
        if (performance.now() >= until) break;
      }
      timer.current = setTimeout(slice);
    };
    slice();
    return () => clearTimeout(timer.current);
  }, [sheet, rows, version, text, column]);

  useLayoutEffect(() => {
    const box = asked.box === 'find' ? find.current : swap.current;
    box?.focus();
    box?.select();
  }, [asked]);

  const go = (direction: 1 | -1) => {
    const { matches } = settled();
    const match = matchAt(matches, beside(matches, at, direction));
    if (match) onGo(match);
  };

  const replaceOne = () => {
    const { list, matches } = settled();
    const index = indexOf(matches, at);
    if (index === -1) return go(1);
    onReplaced(replace(sheet, list, matches, [index], text, replacement));
    const left = settled();
    const from = left.list[at.position] === list[at.position] ? at : { position: at.position, column: -1 };
    const match = matchAt(left.matches, beside(left.matches, from, 1));
    if (match) onGo(match);
  };

  const replaceAll = () => {
    const { list, matches } = settled();
    if (matches.codes.length === 0) return;
    onReplaced(replace(sheet, list, matches, matches.codes.keys(), text, replacement));
    settled();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const box = findingFor(event, mac, 'bar');
    const pressed = shortcutFor('bar', event, mac);
    if (!box && pressed !== 'closeFind' && pressed !== 'shortcuts') return;
    event.preventDefault();
    if (box) onAsk(box);
    else if (pressed === 'shortcuts') onList();
    else onClose();
  };

  const onReturn = (state: 'find' | 'replace') => (event: KeyboardEvent) => {
    const pressed = event.isComposing ? undefined : shortcutFor(state, event, mac);
    if (pressed !== 'nextMatch' && pressed !== 'previousMatch' && pressed !== 'replaceOne') return;
    event.preventDefault();
    if (pressed === 'previousMatch') go(-1);
    else if (pressed === 'nextMatch') go(1);
    else replaceOne();
  };

  return (
    // biome-ignore lint/a11y/useSemanticElements: a browser from before 2023 gives the search element no role
    <div class="sheet-find" role="search" aria-label="Find and replace" onKeyDown={onKeyDown}>
      <input ref={find} type="text" class="input input-sm" aria-label="Find" placeholder="Find" spellcheck={false} autocomplete="off" value={text} onInput={(event) => setText(event.currentTarget.value)} onKeyDown={onReturn('find')} />
      <span class="sheet-count" role="status" aria-label="Matches">
        {text === '' ? '' : `${(indexOf(found, at) + 1).toLocaleString()} of ${count.toLocaleString()}`}
      </span>
      <button type="button" {...STAY} class="btn btn-sm btn-square" aria-label="Previous match" title={`Previous match (${written('previousMatch', mac)})`} disabled={count === 0} onClick={() => go(-1)}>
        <ChevronUp size={ICON} aria-hidden="true" />
      </button>
      <button type="button" {...STAY} class="btn btn-sm btn-square" aria-label="Next match" title={`Next match (${written('nextMatch', mac)})`} disabled={count === 0} onClick={() => go(1)}>
        <ChevronDown size={ICON} aria-hidden="true" />
      </button>
      <span class="sheet-rule" />
      <input ref={swap} type="text" class="input input-sm" aria-label="Replace with" placeholder="Replace with" spellcheck={false} autocomplete="off" value={replacement} onInput={(event) => setReplacement(event.currentTarget.value)} onKeyDown={onReturn('replace')} />
      <button type="button" {...STAY} class="btn btn-sm" disabled={count === 0} onClick={replaceOne}>
        Replace
      </button>
      <button type="button" {...STAY} class="btn btn-sm" disabled={count === 0} onClick={replaceAll}>
        Replace all
      </button>
      <span class="sheet-rule" />
      <select class="select select-sm" aria-label="Look in" value={whole ? 'sheet' : 'column'} onChange={(event) => setWhole(event.currentTarget.value === 'sheet')}>
        <option value="sheet">Sheet</option>
        <option value="column">Column {name}</option>
      </select>
      <span class="sheet-gap" />
      <button type="button" {...STAY} class="btn btn-sm btn-square btn-ghost" aria-label="Close find" title={`Close find (${written('closeFind', mac)})`} onClick={onClose}>
        <X size={ICON} aria-hidden="true" />
      </button>
    </div>
  );
}
