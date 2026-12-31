import { ChevronDown, ChevronUp, X } from 'lucide-preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { usePopover } from '../../hooks';
import type { Sheet } from '../sheet';
import { findingFor } from './editing';
import { shortcutFor, written } from './shortcuts';
import { type Found, type Kind, type Match, type Query, type Replaced, beside, indexOf, matchAt, readable, replace, search, searching } from './finding';

export type Asked = { box: 'find' | 'replace' };

type Props = {
  sheet: Sheet;
  rows: readonly number[];
  version: number;
  at: Match;
  found: Found;
  asked: Asked;
  mac: boolean;
  hidden: readonly string[];
  shown: () => readonly number[];
  veiled: () => readonly number[];
  onVeiled: () => void;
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

export function FindBar({ sheet, rows, version, at, found, asked, mac, hidden, shown, veiled, onVeiled, onAsk, onList, onFound, onGo, onReplaced, onClose }: Props) {
  const [text, setText] = useState('');
  const [replacement, setReplacement] = useState('');
  const [matchCase, setMatchCase] = useState(true);
  const [kind, setKind] = useState<Kind>('text');
  const [columns, setColumns] = useState<readonly number[]>(() => sheet.columns.flatMap(({ name }, index) => (hidden.includes(name) ? [] : [index])));
  const { open, anchor } = usePopover<HTMLSpanElement>();
  const looking = useRef<HTMLButtonElement>(null);
  const menu = useRef<HTMLUListElement>(null);
  const opened = useRef(false);
  const unseen = useRef(hidden);
  const find = useRef<HTMLInputElement>(null);
  const swap = useRef<HTMLInputElement>(null);
  const held = useRef<Held | null>(null);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const count = found.codes.length;

  const isHeld = (list: readonly number[], at: number, query: Query) => {
    const { current } = held;
    return current !== null && current.rows === list && current.version === at && current.text === query.text && current.columns === query.columns && current.matchCase === query.matchCase && current.kind === query.kind;
  };

  const settle = (list: readonly number[], at: number, query: Query, next: Found) => {
    clearTimeout(timer.current);
    held.current = { ...query, rows: list, version: at, found: next };
    onFound(next);
    const covered = veiled();
    if (!next.abandoned && covered.length > 0 && search(sheet, covered, query).codes.length > 0) onVeiled();
    return next;
  };

  const settled = () => {
    const query = { text, columns, matchCase, kind };
    for (;;) {
      const list = shown();
      const matches = isHeld(list, sheet.version, query) && held.current ? held.current.found : settle(list, sheet.version, query, search(sheet, list, query));
      if (shown() === list) return { list, matches };
    }
  };

  useEffect(() => {
    const query = { text, columns, matchCase, kind };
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
  }, [sheet, rows, version, text, columns, matchCase, kind]);

  useEffect(() => {
    const before = unseen.current;
    unseen.current = hidden;
    if (before === hidden) return;
    const named = (names: readonly string[]) => names.map((name) => sheet.columns.findIndex((column) => column.name === name));
    const gone = named(hidden.filter((name) => !before.includes(name)));
    const back = named(before.filter((name) => !hidden.includes(name)));
    if (gone.length + back.length > 0) setColumns((picked) => [...new Set([...picked, ...back])].filter((column) => !gone.includes(column)));
  }, [hidden]);

  useLayoutEffect(() => {
    if (open.value) menu.current?.querySelector('input')?.focus();
    else if (opened.current && (document.activeElement === document.body || document.activeElement === null)) looking.current?.focus();
    opened.current = open.value;
  }, [open.value]);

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
    onReplaced(replace(sheet, list, matches, [index], { text, matchCase, kind }, replacement));
    const left = settled();
    const from = left.list[at.position] === list[at.position] ? at : { position: at.position, column: -1 };
    const match = matchAt(left.matches, beside(left.matches, from, 1));
    if (match) onGo(match);
  };

  const replaceAll = () => {
    const { list, matches } = settled();
    if (matches.codes.length === 0) return;
    onReplaced(replace(sheet, list, matches, matches.codes.keys(), { text, matchCase, kind }, replacement));
    settled();
  };

  const onKeyDown = (event: KeyboardEvent) => {
    const box = findingFor(event, mac, 'bar');
    const pressed = shortcutFor('bar', event, mac);
    if (!box && pressed !== 'closeFind' && pressed !== 'shortcuts' && pressed !== 'lookIn' && pressed !== 'matchCase' && pressed !== 'regex') return;
    event.preventDefault();
    if (box) onAsk(box);
    else if (pressed === 'shortcuts') onList();
    else if (pressed === 'lookIn') open.value = !open.value;
    else if (pressed === 'matchCase') setMatchCase((on) => !on);
    else if (pressed === 'regex') setKind((chosen) => (chosen === 'regex' ? 'text' : 'regex'));
    else onClose();
  };

  const unread = kind === 'regex' && text !== '' && (found.abandoned === true || !readable({ text, kind }));

  const tick = (column: number, on: boolean) => setColumns((picked) => (on ? [...picked, column] : picked.filter((each) => each !== column)));

  const onListKey = (event: KeyboardEvent) => {
    if ((event.key !== 'ArrowDown' && event.key !== 'ArrowUp') || event.altKey) return;
    event.preventDefault();
    const boxes = [...(menu.current?.querySelectorAll('input') ?? [])];
    const on = boxes.indexOf(document.activeElement as HTMLInputElement);
    boxes[(on + (event.key === 'ArrowDown' ? 1 : -1) + boxes.length) % boxes.length]?.focus();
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
      <select class="select select-sm" aria-label="Find as" title={`Regular expression (${written('regex', mac)})`} value={kind} onChange={(event) => setKind(event.currentTarget.value as Kind)}>
        <option value="text">Text</option>
        <option value="regex">Regular expression</option>
      </select>
      <input ref={find} type="text" class={unread ? 'input input-sm input-error' : 'input input-sm'} aria-label="Find" aria-invalid={unread ? 'true' : undefined} placeholder="Find" spellcheck={false} autocomplete="off" value={text} onInput={(event) => setText(event.currentTarget.value)} onKeyDown={onReturn('find')} />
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
      <span ref={anchor} class="anchor">
        <button ref={looking} type="button" class="btn btn-sm" aria-haspopup="true" aria-expanded={open.value} title={`Columns (${written('lookIn', mac)})`} onClick={() => (open.value = !open.value)}>
          Columns
          <span class="sheet-looked">
            {columns.length} of {sheet.columns.length}
          </span>
          <ChevronDown size={ICON} aria-hidden="true" />
        </button>
        {open.value && (
          // biome-ignore lint/a11y/useSemanticElements: a fieldset would draw a frame and a legend inside the menu
          <ul ref={menu} class="popover sheet-columns" role="group" aria-label="Columns" onKeyDown={onListKey}>
            <li>
              <label>
                <input type="checkbox" class="checkbox checkbox-sm" checked={columns.length === sheet.columns.length} indeterminate={columns.length > 0 && columns.length < sheet.columns.length} onChange={(event) => setColumns(event.currentTarget.checked ? sheet.columns.map((_, index) => index) : [])} />
                All
              </label>
            </li>
            {sheet.columns.map(({ name }, index) => (
              <li key={name}>
                <label>
                  <input type="checkbox" class="checkbox checkbox-sm" checked={columns.includes(index)} onChange={(event) => tick(index, event.currentTarget.checked)} />
                  {name}
                </label>
              </li>
            ))}
          </ul>
        )}
      </span>
      <label class="sheet-switch" title={`Match case (${written('matchCase', mac)})`}>
        <input type="checkbox" class="checkbox checkbox-sm" checked={matchCase} onChange={(event) => setMatchCase(event.currentTarget.checked)} />
        Match case
      </label>
      <span class="sheet-gap" />
      <button type="button" {...STAY} class="btn btn-sm btn-square btn-ghost" aria-label="Close find" title={`Close find (${written('closeFind', mac)})`} onClick={onClose}>
        <X size={ICON} aria-hidden="true" />
      </button>
    </div>
  );
}
