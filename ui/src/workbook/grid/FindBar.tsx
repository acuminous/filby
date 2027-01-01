import { ChevronDown, ChevronUp, X } from 'lucide-preact';
import { useEffect, useLayoutEffect, useRef, useState } from 'preact/hooks';

import { usePopover } from '../../hooks';
import type { Sheet } from '../sheet';
import { findingFor } from './editing';
import { shortcutFor, written } from './shortcuts';
import { type Finder, createFinder } from './finder';
import { type Found, type Kind, type Match, type Query, type Replaced, beside, indexOf, matchAt, put, readable, replace, search, searching, targetsOf } from './finding';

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

type Settled = { list: readonly number[]; version: number; matches: Found };

type Seeking = Query & { rows: readonly number[]; version: number; answer: Promise<Found | undefined> };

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

  const finder = useRef<Finder | undefined>(undefined);
  const seeking = useRef<Seeking | null>(null);
  const acting = useRef(false);
  const latest = useRef({ text, columns, matchCase, kind, at });
  latest.current = { text, columns, matchCase, kind, at };

  const matching = (held: Query, query: Query) => held.text === query.text && held.columns === query.columns && held.matchCase === query.matchCase && held.kind === query.kind;

  const isHeld = (list: readonly number[], at: number, query: Query) => {
    const { current } = held;
    return current !== null && current.rows === list && current.version === at && matching(current, query);
  };

  const settle = (list: readonly number[], at: number, query: Query, next: Found, covered: boolean) => {
    clearTimeout(timer.current);
    held.current = { ...query, rows: list, version: at, found: next };
    onFound(next);
    if (covered) onVeiled();
    return next;
  };

  const covers = (query: Query) => {
    const covered = veiled();
    return covered.length > 0 && search(sheet, covered, query).codes.length > 0;
  };

  const settled = () => {
    const query = { text, columns, matchCase, kind };
    for (;;) {
      const list = shown();
      const matches = isHeld(list, sheet.version, query) && held.current ? held.current.found : settle(list, sheet.version, query, search(sheet, list, query), covers(query));
      if (shown() === list) return { list, matches };
    }
  };

  const worker = () => {
    finder.current ??= createFinder(sheet);
    return finder.current;
  };

  const sought = (list: readonly number[], at: number, query: Query) => {
    const { current } = seeking;
    if (current && current.rows === list && current.version === at && matching(current, query)) return current.answer;
    const answer = worker()
      .search(list, veiled(), query)
      .then((looked) => {
        if (looked && sheet.version === at && shown() === list && matching(latest.current, query)) return settle(list, at, query, looked.found, looked.veiled);
        if (seeking.current?.answer === answer) seeking.current = null;
        return undefined;
      });
    seeking.current = { ...query, rows: list, version: at, answer };
    return answer;
  };

  const settledLater = async (): Promise<Settled | undefined> => {
    const query = { text, columns, matchCase, kind };
    for (;;) {
      const list = shown();
      const at = sheet.version;
      if (isHeld(list, at, query) && held.current) return { list, version: at, matches: held.current.found };
      const matches = await sought(list, at, query);
      if (matches) return { list, version: at, matches };
      if (!finder.current || !matching(latest.current, query) || (shown() === list && sheet.version === at)) return undefined;
    }
  };

  const act = async (action: () => Promise<void>) => {
    if (acting.current) return;
    acting.current = true;
    try {
      await action();
    } finally {
      acting.current = false;
    }
  };

  useEffect(
    () => () => {
      finder.current?.close();
      finder.current = undefined;
      seeking.current = null;
    },
    [sheet],
  );

  useEffect(() => {
    const query = { text, columns, matchCase, kind };
    if (isHeld(rows, version, query)) return;
    if (kind === 'regex') return void sought(rows, version, query);
    const run = searching(sheet, rows, query);
    const slice = () => {
      const until = performance.now() + BUDGET;
      for (;;) {
        const step = run.next();
        if (step.done) return void settle(rows, version, query, step.value, covers(query));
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

  const step = (matches: Found, from: Match, direction: 1 | -1) => {
    const match = matchAt(matches, beside(matches, from, direction));
    if (match) onGo(match);
  };

  const after = (left: Pick<Settled, 'list' | 'matches'>, list: readonly number[], from: Match) => step(left.matches, left.list[from.position] === list[from.position] ? from : { position: from.position, column: -1 }, 1);

  const swapped = async ({ list, version: at, matches }: Settled, indexes: Iterable<number>) => {
    const query = { text, columns, matchCase, kind };
    if (sheet.version !== at) return false;
    const targets = targetsOf(sheet, list, matches, indexes);
    const values = await worker().replace(targets, query, replacement);
    if (values === 'abandoned') settle(list, at, query, { codes: [], width: matches.width, abandoned: true }, false);
    if (!values || values === 'abandoned' || sheet.version !== at) return false;
    onReplaced(put(sheet, targets, values));
    return true;
  };

  const go = (direction: 1 | -1) => {
    if (kind !== 'regex') return step(settled().matches, at, direction);
    void act(async () => {
      const found = await settledLater();
      if (found) step(found.matches, latest.current.at, direction);
    });
  };

  const replaceOne = () => {
    if (kind === 'regex') {
      return void act(async () => {
        const found = await settledLater();
        if (!found) return;
        const from = latest.current.at;
        const index = indexOf(found.matches, from);
        if (index === -1) return step(found.matches, from, 1);
        if (!(await swapped(found, [index]))) return;
        const left = await settledLater();
        if (left) after(left, found.list, from);
      });
    }
    const { list, matches } = settled();
    const index = indexOf(matches, at);
    if (index === -1) return go(1);
    onReplaced(replace(sheet, list, matches, [index], { text, matchCase }, replacement));
    after(settled(), list, at);
  };

  const replaceAll = () => {
    if (kind === 'regex') {
      return void act(async () => {
        const found = await settledLater();
        if (found && found.matches.codes.length > 0) await swapped(found, found.matches.codes.keys());
      });
    }
    const { list, matches } = settled();
    if (matches.codes.length === 0) return;
    onReplaced(replace(sheet, list, matches, matches.codes.keys(), { text, matchCase }, replacement));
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
