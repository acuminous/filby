import { type Signal, useSignal } from '@preact/signals';
import { ArrowDownAZ, ArrowDownToLine, Brackets, ChevronLeft, ChevronRight, Copy, Eraser, Eye, EyeOff, Keyboard, ListChecks, Maximize2, Plus, Redo2, RotateCcw, Search, Undo2, X, ZoomIn, ZoomOut } from 'lucide-preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { Notice } from '../../components/Notice';
import { plural } from '../../format';
import { formatClipboard, parseClipboard } from '../clipboard';
import type { Change, Failed, Sheet } from '../sheet';
import { suggestionsFor } from '../suggestions';
import { type UnwantedClass, fixUnwanted, unwantedIn } from '../unwanted';
import { type Cell, formatJson, readList, shownItem, shownList, spelled } from '../values';
import { NARROWEST, boxOf, fitted, offScreen, revealed, shapeOf, turned, widestLine, widthFor } from './columns';
import { Editor, offeredBy, stretch, takesArrow } from './Editor';
import { type Mode, actionFor, findingFor, historyFor, isClearing, isEditing, isFillDown, isReverting, isTyping } from './editing';
import { FailureBar } from './FailureBar';
import { beside, hiddenWithout, indexAt } from './failures';
import { fillEdits, stretched } from './filling';
import { type Asked, FindBar } from './FindBar';
import { type Found, type Match, NOTHING, type Replaced, columnsOf, foundIn } from './finding';
import { type Hidden, type Refused, beneath, crosses, deletedIn, hiddenAmong, hiddenOf, hiddenRows, keepHidden, keepVeiled, listed, onScreen, refusal, shownOf, veiledOf } from './hiding';
import './grid.css';
import { landing } from './landing';
import { ListBox } from './ListBox';
import { columnsIn, copied, hiddenOutside, landed, moved as remapped, paste as pasteInto, targetOf } from './pasting';
import { HEAD, LINE, RowLines, drawnAt, linesIn, linesOf, pageFrom } from './rows';
import { ShortcutsBox } from './ShortcutsBox';
import { shortcutFor, written } from './shortcuts';
import { EVERYTHING, type Point, type Rect, START, type Selected, cellAt, clamped, columnsAt, holds, isMac, moveFor, moved, rangeOf, rowsAt, toSheet } from './selection';
import { Tool, Toolbar } from './Toolbar';
import { UnwantedBox } from './UnwantedBox';
import { ValueBox } from './ValueBox';
import { type View, ZOOMS, readView, writeView, zoomFrom } from './view';

type Boxed = { row: number; column: number; text: string; edit: boolean };

type Listed = { row: number; column: number; typed?: string; edit: boolean };

type Warned = { block: string[][]; found: Record<UnwantedClass, number> };

export type Check = { run: () => void; state?: { status: 'checking' } | { status: 'passed'; version: number } | { status: 'failed'; error: Error; version: number } };

type Hit = { type: 'all' } | { type: 'cell'; row: number; column: number } | { type: 'row'; row: number } | { type: 'column'; column: number };

const ICON = 14;
const CELL_FONT = 13;
const KEY_ROOM = 34;
const LIST_ROOM = 18;
const MARKS = { added: 'Added', changed: 'Changed', deleted: 'Deleted' };

const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

const ids = new WeakMap<Sheet, number>();
const checksSeen = new WeakMap<Sheet, number>();
let made = 0;

function idOf(sheet: Sheet) {
  const held = ids.get(sheet) ?? ++made;
  ids.set(sheet, held);
  return held;
}

function hitOf(target: EventTarget | null): Hit | undefined {
  const element = target instanceof Element ? target.closest<HTMLElement>('[data-r], [data-c], [data-all]') : null;
  if (!element) return undefined;
  const { r, c, all } = element.dataset;
  if (all !== undefined) return { type: 'all' };
  if (r !== undefined && c !== undefined) return { type: 'cell', row: Number(r), column: Number(c) };
  if (r !== undefined) return { type: 'row', row: Number(r) };
  return { type: 'column', column: Number(c) };
}

export function SheetView({ sheet, check, design }: { sheet: Sheet; check?: Check; design?: string }) {
  const id = idOf(sheet);
  return <Grid key={id} id={id} sheet={sheet} check={check} design={design} />;
}

function Grid({ sheet, id, check, design }: { sheet: Sheet; id: number; check: Check | undefined; design: string | undefined }) {
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const frame = useRef<number | null>(null);
  const drag = useRef<'cells' | 'rows' | 'columns' | 'fill' | null>(null);
  const fillTo = useRef<Point | null>(null);
  const ended = useRef(() => {});
  const taken = useRef((_: ClipboardEvent) => {});
  const back = useRef(false);
  const resize = useRef<{ name: string; from: number; width: number; now?: number } | null>(null);
  const wanted = useRef(false);
  const [, redraw] = useState(0);
  const [view, setView] = useState(() => readView(sheet.entity, sheet.columns));
  const [hidden, setHidden] = useState(() => hiddenOf(sheet));
  const [veiled, setVeiled] = useState(() => veiledOf(sheet));
  const [changedOnly, setChangedOnly] = useState(false);
  const [selected, setSelected] = useState(START);
  const chosen = useRef(selected);
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [size, setSize] = useState({ width: 0, height: 0, bar: 0 });
  const [resizing, setResizing] = useState<{ name: string; width: number } | null>(null);
  const [boxed, setBoxed] = useState<Boxed | null>(null);
  const [itemised, setItemised] = useState<Listed | null>(null);
  const [layout, setLayout] = useState(0);
  const [editing, setEditing] = useState(false);
  const [filling, setFilling] = useState<Point | null>(null);
  const [warned, setWarned] = useState<Warned | null>(null);
  const [pasted, setPasted] = useState<{ written: number; cells: number } | null>(null);
  const [finding, setFinding] = useState<Asked | null>(null);
  const [found, setFound] = useState(NOTHING);
  const [replaced, setReplaced] = useState<Replaced | null>(null);
  const [barred, setBarred] = useState<Refused | null>(null);
  const [listing, setListing] = useState(false);
  const area = useRef<HTMLTextAreaElement>(null);
  const session = useRef<{ row: number; column: number; mode: Mode } | null>(null);
  const draft = useSignal('');
  const pick = useSignal<number | undefined>(undefined);
  const refused = useSignal(false);
  const objection = useSignal<string | undefined>(undefined);

  const mac = isMac(navigator.platform);
  const scale = view.zoom / 100;
  const visible = useMemo(() => shownOf(sheet, hidden), [sheet, hidden]);
  const tall = useMemo(() => visible.filter((index) => sheet.columns[index]?.kind !== 'json' && !sheet.columns[index]?.list), [sheet, visible]);
  const lines = useMemo(() => new RowLines(), [tall]);
  const rows = listed(sheet, changedOnly, veiled);
  const tops = useMemo(() => lines.tops(rows, (row) => linesOf(sheet.cells(row), tall)), [lines, rows, layout]);
  const widths = visible.map((index) => {
    const name = sheet.columns[index]?.name ?? '';
    return resizing?.name === name ? resizing.width : (view.widths[name] ?? widthFor(sheet.columns[index]));
  });
  const shape = shapeOf(widths, view.freeze ? sheet.keyCount : 0, sheet.size);
  const bounds = { rows: rows.length, columns: visible.length };
  const current = clamped(selected, bounds);
  const range = rangeOf(current, bounds);
  const { focus } = current;
  const activeRow = rows[focus.row];
  const activeColumn = visible[focus.column];
  const declared = activeColumn === undefined ? undefined : sheet.columns[activeColumn];
  const value = activeRow === undefined || activeColumn === undefined ? null : sheet.value(activeRow, activeColumn);
  const json = declared?.kind === 'json' && !declared.list;
  const fixed = activeRow === undefined || activeColumn === undefined || sheet.isReadOnly(activeRow, activeColumn);
  const was = activeRow !== undefined && activeColumn !== undefined && activeRow >= 0 && sheet.isChanged(activeRow, activeColumn) ? sheet.inForce(activeRow, activeColumn) : null;
  const height = Math.min(size.height, innerHeight) / scale;
  const drawn = drawnAt(tops, scroll.top / scale - HEAD, height);
  const across = { left: scroll.left / scale, width: size.width / scale };
  const more = offScreen(shape, across);
  const activeId = `sheet-${id}-active`;
  const activeDrawn = activeRow !== undefined && focus.row >= drawn.start && focus.row < drawn.end;
  const hideable = current.kind === 'rows' || current.kind === 'all' ? [] : visible.slice(range.left, range.right + 1).filter((index) => !sheet.columns[index]?.key);
  const cell = boxOf(shape, tops, focus.row, focus.column);
  const box = focus.column < shape.frozen ? { ...cell, left: cell.left + scroll.left / scale } : cell;
  const placed = useRef(box);
  placed.current = box;
  const version = sheet.version;
  const picked = useMemo(() => toSheet(current, rows, visible, !changedOnly), [current.kind, range.top, range.bottom, range.left, range.right, rows, visible, changedOnly]);
  const revertable = useMemo(() => sheet.canRevert(picked), [sheet, picked, version]);
  const deletable = useMemo(() => {
    for (let position = range.top; position <= range.bottom; position++) if (sheet.status(rows[position] as number) !== 'deleted') return true;
    return false;
  }, [sheet, rows, range.top, range.bottom, version]);
  const copiable = rows.length > 0 && current.kind !== 'columns' && current.kind !== 'all';
  const preview = filling ? stretched(range, filling) : undefined;
  const handled = current.kind === 'cells' && !editing;
  const lit = useMemo(() => foundIn(found, drawn.start, drawn.end), [found, drawn.start, drawn.end]);
  const failures = sheet.failures();
  const { deleted } = sheet.counts;
  const whole = current.kind === 'rows';
  const failing = indexAt(failures, { row: activeRow, column: activeColumn, whole });
  const checked = check?.state;
  const stuck = widths.map((_, column) => (column < shape.frozen ? { left: `${shape.lefts[column]}px` } : undefined));

  const latest = useRef({ scale, view, hidden, visible, veiled });
  latest.current = { scale, view, hidden, visible, veiled };

  const update = (patch: Partial<View>) => {
    const next = { ...latest.current.view, ...patch };
    latest.current.view = next;
    setView(next);
    writeView(sheet.entity, next);
  };

  const cover = (next: readonly string[]) => {
    latest.current.hidden = next;
    latest.current.visible = shownOf(sheet, next);
    keepHidden(sheet, next);
    setHidden(next);
    setBarred(null);
  };

  const rest = () => table.current?.focus({ preventScroll: true });

  const select = (next: Selected) => {
    chosen.current = next;
    setSelected(next);
    setBarred(null);
  };

  const uncover = (kept: readonly string[]) => {
    const before = latest.current.visible;
    if (kept.length === latest.current.hidden.length) return before;
    select(remapped(clamped(chosen.current, { rows: rows.length, columns: before.length }), before, shownOf(sheet, kept)));
    cover(kept);
    return latest.current.visible;
  };

  const settle = () => {
    const element = scroller.current;
    if (element) setScroll((was) => (was.top === element.scrollTop && was.left === element.scrollLeft ? was : { top: element.scrollTop, left: element.scrollLeft }));
  };

  const reveal = (to: Selected) => {
    const element = scroller.current;
    if (!element) return;
    let { scrollTop: top, scrollLeft: left } = element;
    if (to.kind === 'cells' || to.kind === 'rows') {
      const above = (tops[to.focus.row] ?? 0) * scale;
      const below = (HEAD + (tops[to.focus.row + 1] ?? 0)) * scale;
      if (above < top) top = above;
      else if (below > top + element.clientHeight) top = below - element.clientHeight;
    }
    if (to.kind === 'cells' || to.kind === 'columns') left = revealed(shape, to.focus.column, { left: left / scale, width: element.clientWidth / scale }) * scale;
    if (top !== element.scrollTop) element.scrollTop = top;
    if (left !== element.scrollLeft) element.scrollLeft = left;
    settle();
  };

  useEffect(() => {
    const counted = new Set(tall);
    const edited = function* (cells: readonly { row: number; column: number }[]) {
      for (const each of cells) if (counted.has(each.column)) yield each;
    };
    return sheet.subscribe((change) => {
      if (change.structure) lines.forget(change.rows);
      const resized =
        change.structure ||
        lines.resized(
          edited(change.cells),
          (row, column) => linesIn(sheet.value(row, column)),
          (row) => linesOf(sheet.cells(row), tall),
        );
      if (resized) setLayout((count) => count + 1);
      setPasted(null);
      setReplaced(null);
      setBarred(null);
      redraw((count) => count + 1);
    });
  }, [sheet, lines]);

  useLayoutEffect(() => {
    const element = scroller.current;
    if (!element) return;
    const measure = () => {
      const next = { width: element.clientWidth, height: element.clientHeight, bar: element.offsetWidth - element.clientWidth };
      setSize((was) => (was.width === next.width && was.height === next.height && was.bar === next.bar ? was : next));
    };
    measure();
    if (typeof ResizeObserver === 'undefined') return;
    const observer = new ResizeObserver(measure);
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  const zoomed = useRef(scale);
  useLayoutEffect(() => {
    const element = scroller.current;
    if (element && zoomed.current !== scale) {
      element.scrollTop = (element.scrollTop / zoomed.current) * scale;
      element.scrollLeft = (element.scrollLeft / zoomed.current) * scale;
      settle();
    }
    zoomed.current = scale;
  }, [scale]);

  useLayoutEffect(() => {
    if (back.current && !warned && !listing) {
      back.current = false;
      rest();
    }
    if (!wanted.current) return;
    wanted.current = false;
    reveal(current);
  });

  useEffect(() => {
    const move = (event: MouseEvent) => {
      const held = resize.current;
      if (!held) return;
      held.now = Math.max(NARROWEST, held.width + (event.clientX - held.from) / latest.current.scale);
      setResizing({ name: held.name, width: held.now });
    };
    const up = () => {
      const held = resize.current;
      const filled = drag.current === 'fill';
      drag.current = null;
      resize.current = null;
      if (filled) ended.current();
      if (held?.now === undefined) return;
      update({ widths: { ...latest.current.view.widths, [held.name]: Math.round(held.now) } });
      setResizing(null);
    };
    const take = (event: Event) => taken.current(event as ClipboardEvent);
    const CLIPBOARD = ['copy', 'cut', 'paste', 'beforecopy', 'beforecut', 'beforepaste'];
    for (const type of CLIPBOARD) document.addEventListener(type, take);
    const keepHistory = (event: InputEvent) => {
      if (session.current && event.target !== area.current && (event.inputType === 'historyUndo' || event.inputType === 'historyRedo')) event.preventDefault();
    };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
    document.addEventListener('beforeinput', keepHistory, true);
    return () => {
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
      document.removeEventListener('beforeinput', keepHistory, true);
      for (const type of CLIPBOARD) document.removeEventListener(type, take);
      if (frame.current !== null) cancelAnimationFrame(frame.current);
    };
  }, []);

  const onScroll = () => {
    if (frame.current !== null) return;
    frame.current = requestAnimationFrame(() => {
      frame.current = null;
      settle();
    });
  };

  const here = () => {
    const at = clamped(chosen.current, bounds).focus;
    return { row: rows[at.row], column: visible[at.column] };
  };

  const write = (text: string) => {
    const element = area.current;
    if (!element) return;
    if (element.value !== text) element.value = text;
    draft.value = text;
    pick.value = undefined;
    refused.value = false;
    objection.value = undefined;
    stretch(element, placed.current);
  };

  const begin = (mode: Mode, typed?: string) => {
    const { row, column } = here();
    const field = column === undefined ? undefined : sheet.columns[column];
    const element = area.current;
    if (row === undefined || column === undefined || !field || !element || sheet.isReadOnly(row, column)) return false;
    const held = sheet.value(row, column) ?? '';
    if (field.list) {
      setItemised({ row, column, typed, edit: true });
      return true;
    }
    if (field.kind === 'json') {
      setBoxed({ row, column, text: typed ?? formatJson(held), edit: true });
      return true;
    }
    const text = mode === 'edit' ? held : '';
    session.current = { row, column, mode };
    element.parentElement?.classList.add('on');
    element.value = text;
    element.focus({ preventScroll: true });
    element.setSelectionRange(text.length, text.length);
    write(text);
    setEditing(true);
    wanted.current = true;
    return true;
  };

  const stop = () => {
    session.current = null;
    refused.value = false;
    objection.value = undefined;
    setEditing(false);
  };

  const cancel = () => {
    stop();
    rest();
  };

  const suggesting = () => (session.current ? suggestionsFor(sheet, session.current.row, session.current.column) : undefined);

  const complete = () => {
    const held = session.current;
    const element = area.current;
    const field = held ? sheet.columns[held.column] : undefined;
    if (!element || !field) return false;
    const offered = offeredBy(field, element.value, pick.peek(), suggesting());
    const option = offered?.options[offered.picked];
    if (option === undefined) return false;
    write(option);
    return false;
  };

  const store = () => {
    const held = session.current;
    const element = area.current;
    const field = held ? sheet.columns[held.column] : undefined;
    if (!held || !element || !field) return true;
    const change = sheet.edit([{ row: held.row, column: held.column, value: spelled(field, element.value) }]);
    const [refusal] = change.refused;
    if (refusal) {
      refused.value = true;
      objection.value = refusal.message;
      return false;
    }
    stop();
    return true;
  };

  const leave = () => {
    if (!session.current) return;
    complete();
    if (!store()) stop();
  };

  const go = (row: number, by: { rows: number; columns: number }) => {
    const from = clamped(chosen.current, bounds).focus;
    const list = shownRows();
    const at = changedOnly ? list.indexOf(row) : from.row;
    const base = at === -1 ? from.row - (by.rows > 0 ? 1 : 0) : at;
    select(clamped(cellAt({ row: base + by.rows, column: from.column + by.columns }), { rows: list.length, columns: visible.length }));
    wanted.current = true;
    rest();
  };

  const onInput = () => write(area.current?.value ?? '');

  const onEditKey = (event: KeyboardEvent) => {
    const held = session.current;
    const element = area.current;
    if (!held || !element || event.isComposing) return;
    if (seek(event, 'editing')) return;
    const offered = offeredBy(sheet.columns[held.column], element.value, pick.peek(), suggesting());
    const action = actionFor(event, { mode: held.mode, offering: takesArrow(offered, event.key), mac });
    if (!action) return;
    event.preventDefault();
    if (action.type === 'cancel') return cancel();
    if (action.type === 'mode') held.mode = held.mode === 'enter' ? 'edit' : 'enter';
    if (action.type === 'pick' && offered) pick.value = Math.max(-1, Math.min(offered.options.length - 1, offered.picked + action.by));
    if (action.type === 'break') {
      element.setRangeText('\n', element.selectionStart, element.selectionEnd, 'end');
      write(element.value);
    }
    if (action.type !== 'commit' || complete()) return;
    if (store()) go(held.row, action);
  };

  const choose = (option: string) => {
    const held = session.current;
    const element = area.current;
    const field = held ? sheet.columns[held.column] : undefined;
    if (!held || !element || !field) return;
    write(option);
    if (store()) go(held.row, { rows: 1, columns: 0 });
  };

  const shownRows = () => listed(sheet, changedOnly, latest.current.veiled);

  const rowsAcross = (span: Pick<Rect, 'top' | 'bottom'>, whole: boolean) => hiddenRows(listed(sheet, changedOnly, false), shownRows(), span, whole);

  const refuse = (did: Refused['did'], kind: Selected['kind'], span: Rect, cells = (span.bottom - span.top + 1) * (span.right - span.left + 1)) => {
    const crossed: Hidden = { columns: hiddenAmong(columnsIn(kind, visible, span, sheet.columns.length), visible), rows: rowsAcross(span, kind === 'columns' || kind === 'all') };
    if (crosses(crossed)) setBarred({ did, cells, hidden: crossed });
    return crosses(crossed);
  };

  const clear = () => {
    const at = clamped(chosen.current, bounds);
    if (!refuse('cleared', at.kind, rangeOf(at, bounds))) sheet.clear(toSheet(at, rows, visible, !changedOnly));
  };

  const reach = () => {
    const before = shownRows();
    const at = clamped(chosen.current, { rows: before.length, columns: visible.length });
    return { before, at, span: rangeOf(at, { rows: before.length, columns: visible.length }) };
  };

  const follow = (change: Change, before: readonly number[], column?: number) => {
    const found = landing(sheet, change, before, shownRows(), visible, clamped(chosen.current, bounds).focus);
    if (!found) return;
    select(column === undefined || found.kind !== 'rows' ? found : cellAt({ row: found.focus.row, column }, cellAt({ row: found.anchor.row, column })));
    wanted.current = true;
    rest();
  };

  const stay = (change: Change, { before, at, span }: ReturnType<typeof reach>) => {
    if (change.rows.size === 0) return;
    const after = shownRows();
    if (after.length !== before.length) select(cellAt({ row: Math.max(0, Math.min(span.top, after.length - 1)), column: at.focus.column }));
    wanted.current = true;
    rest();
  };

  const undo = () => {
    const before = shownRows();
    follow(sheet.undo(), before);
  };

  const redo = () => {
    const before = shownRows();
    follow(sheet.redo(), before);
  };

  const addRow = () => {
    const { before, span } = reach();
    follow(sheet.addRows(before[span.bottom] ?? null), before, 0);
  };

  const copyRow = () => {
    const { before, span } = reach();
    follow(sheet.copyRows(before.slice(span.top, span.bottom + 1)), before, Math.max(0, sheet.keyCount - 1));
  };

  const deleteRow = () => {
    const held = reach();
    stay(sheet.deleteRows(held.before.slice(held.span.top, held.span.bottom + 1)), held);
  };

  const revert = () => {
    const held = reach();
    stay(sheet.revert(toSheet(held.at, held.before, visible, !changedOnly)), held);
  };

  const unhide = (first: number, last: number) => uncover(hiddenOutside(sheet, latest.current.hidden, first, last));

  const taking = () => {
    const held = reach();
    const everyRow = (held.at.kind === 'columns' || held.at.kind === 'all') && !changedOnly;
    return { held, everyRow, rows: held.before.slice(held.span.top, held.span.bottom + 1), columns: onScreen(visible, held.span) };
  };

  const cut = () => {
    const { held, everyRow, rows: gone, columns } = taking();
    stay(sheet.clear({ rows: everyRow ? 'all' : gone, columns }), held);
  };

  const put = (block: readonly (readonly string[])[]) => {
    const { before, at, span } = reach();
    const done = pasteInto(sheet, block, before, visible, { kind: at.kind, span });
    if (!done) return;
    select(landed(shownRows(), visible, done, at.focus));
    setPasted(done.written < done.cells ? { written: done.written, cells: done.cells } : null);
    wanted.current = true;
    rest();
  };

  const paste = (text: string) => {
    const block = parseClipboard(text);
    const { at, span } = reach();
    const target = targetOf(block, visible, { kind: at.kind, span }, sheet.columns.length);
    const crossed: Hidden = { columns: hiddenAmong(target?.columns ?? [], visible), rows: target ? rowsAcross(target, target.whole) : 0 };
    if (target && crosses(crossed)) return setBarred({ did: 'pasted', cells: target.cells, hidden: crossed });
    const found = unwantedIn(block);
    if (found.edges + found.invisible + found.typographic > 0) setWarned({ block, found });
    else put(block);
  };

  const settleUnwanted = (fixed?: UnwantedClass[]) => {
    const held = warned;
    back.current = true;
    setWarned(null);
    if (held && fixed) put(fixUnwanted(held.block, fixed));
  };

  taken.current = (event) => {
    const data = event.clipboardData;
    if (document.activeElement !== table.current) return;
    event.preventDefault();
    if (!data || event.type.startsWith('before')) return;
    if (event.type === 'paste') {
      if (data.types.includes('text/plain')) paste(data.getData('text/plain'));
      return;
    }
    const { held, rows: lines, columns } = taking();
    if (event.type === 'cut' && refuse('cut', held.at.kind, held.span)) return;
    data.setData('text/plain', formatClipboard(copied(sheet, lines, columns)));
    if (event.type === 'cut') cut();
  };

  const list = () => {
    leave();
    setListing(true);
  };

  const closeList = () => {
    back.current = true;
    setListing(false);
  };

  const seek = (event: KeyboardEvent, state: 'sheet' | 'editing') => {
    const box = findingFor(event, mac, state);
    if (!box && shortcutFor(state, event, mac) !== 'shortcuts') return false;
    event.preventDefault();
    if (box) setFinding({ box });
    else list();
    return true;
  };

  const closeFind = () => {
    setFinding(null);
    setFound(NOTHING);
    rest();
  };

  const goTo = ({ position, column }: Match) => {
    select(cellAt({ row: position, column: Math.max(0, unhide(column, column).indexOf(column)) }));
    wanted.current = true;
  };

  const showHolding = (columns: ReadonlySet<number>) => uncover(latest.current.hidden.filter((name) => !columns.has(sheet.columns.findIndex((column) => column.name === name))));

  const onFound = (next: Found) => {
    setFound(next);
    if (latest.current.hidden.length > 0) showHolding(columnsOf(next));
  };

  const onReplaced = (done: Replaced) => {
    showHolding(new Set(done.columns));
    setReplaced(done.written < done.cells ? done : null);
  };

  const veil = (on: boolean) => {
    const before = shownRows();
    const at = clamped(chosen.current, { rows: before.length, columns: latest.current.visible.length }).focus;
    latest.current.veiled = on;
    keepVeiled(sheet, on);
    setVeiled(on);
    select(cellAt({ row: beneath(sheet, before, shownRows(), at.row), column: at.column }));
    wanted.current = true;
  };

  const showFailing = (failed: readonly Failed[]) => {
    if (latest.current.veiled && failed.some(({ row }) => sheet.status(row) === 'deleted')) veil(false);
    const kept = hiddenWithout(sheet, latest.current.hidden, failed);
    if (kept !== latest.current.hidden) cover(kept);
    return latest.current.visible;
  };

  const toFailure = (failed: Failed, shown: readonly Failed[] = [failed]) => {
    const every = changedOnly && !sheet.changedRows().includes(failed.row);
    if (every) setChangedOnly(false);
    const columns = showFailing(shown);
    const position = listed(sheet, changedOnly && !every, latest.current.veiled).indexOf(failed.row);
    if (position === -1) return;
    select(failed.column === undefined ? rowsAt(position) : cellAt({ row: position, column: Math.max(0, columns.indexOf(failed.column)) }));
    wanted.current = true;
  };

  const step = (direction: 1 | -1) => {
    const { row, column } = here();
    const next = beside(sheet, failures, { row, column, whole: clamped(chosen.current, bounds).kind === 'rows' }, direction);
    if (next) toFailure(next);
  };

  const runCheck = () => {
    leave();
    check?.run();
  };

  useLayoutEffect(() => {
    if ((checksSeen.get(sheet) ?? 0) === sheet.checks) return;
    checksSeen.set(sheet, sheet.checks);
    const [first] = failures;
    if (!first || sheet.stopping === 0) return;
    if (session.current) showFailing(failures);
    else toFailure(first, failures);
  }, [sheet.checks]);

  const fill = (source: Rect, target: Rect, kind: Selected['kind']) => {
    const cells = (target.bottom - target.top + 1) * (target.right - target.left + 1) - (source.bottom - source.top + 1) * (source.right - source.left + 1);
    if (refuse('filled', kind, target, cells)) return false;
    sheet.edit(fillEdits(sheet, shownRows(), visible, source, target), 'pasted');
    return true;
  };

  const fillDown = () => {
    const { at, span } = reach();
    if (span.bottom > span.top) fill({ ...span, bottom: span.top }, span, at.kind);
    rest();
  };

  ended.current = () => {
    const { span } = reach();
    const target = fillTo.current ? stretched(span, fillTo.current) : undefined;
    fillTo.current = null;
    setFilling(null);
    if (!target || !fill(span, target, 'cells')) return;
    select(cellAt({ row: target.top, column: target.left }, cellAt({ row: target.bottom, column: target.right })));
  };

  const saveBox = (text: string) => {
    if (!boxed) return undefined;
    const [refusal] = sheet.edit([{ row: boxed.row, column: boxed.column, value: text.trim() }]).refused;
    return refusal ? (refusal.message ?? '') : undefined;
  };

  const saveList = (value: Cell) => {
    if (!itemised) return undefined;
    const [refusal] = sheet.edit([{ row: itemised.row, column: itemised.column, value }]).refused;
    return refusal ? (refusal.message ?? '') : undefined;
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (seek(event, 'sheet')) return;
    const history = historyFor(event, mac);
    if (history) {
      event.preventDefault();
      if (history === 'undo') undo();
      else redo();
      return;
    }
    if (isFillDown(event, mac)) {
      event.preventDefault();
      fillDown();
      return;
    }
    if (isReverting(event, mac)) {
      event.preventDefault();
      const held = reach();
      if (sheet.canRevert(toSheet(held.at, held.before, visible, !changedOnly))) revert();
      return;
    }
    const starting = isEditing(event, mac);
    const clearing = isClearing(event, mac);
    if (starting || clearing || isTyping(event)) {
      const { row, column } = here();
      const field = column === undefined ? undefined : sheet.columns[column];
      const boxing = field?.list || field?.kind === 'json';
      if (starting) begin('edit');
      else if (clearing) clear();
      else if (boxing) begin('enter', event.key.length === 1 ? event.key : '');
      else if (begin('enter')) return;
      if (row === undefined || starting || event.key === ' ' || boxing || clearing) event.preventDefault();
      return;
    }
    const move = moveFor(event, mac);
    if (!move) return;
    const page = Math.max(LINE, height - HEAD);
    const from = clamped(chosen.current, bounds);
    const next = moved(from, move, bounds, (row, direction) => pageFrom(tops, row, direction, page));
    if (event.key === 'Tab' && from.kind === 'cells' && next.focus.column === from.focus.column) return;
    event.preventDefault();
    select(next);
    reveal(next);
  };

  const onMouseDown = (event: MouseEvent) => {
    if (event.button !== 0) return;
    const resizer = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-resize]') : null;
    const column = resizer ? visible[Number(resizer.dataset.resize)] : undefined;
    if (column !== undefined) {
      event.preventDefault();
      const name = sheet.columns[column]?.name ?? '';
      resize.current = { name, from: event.clientX, width: view.widths[name] ?? widthFor(sheet.columns[column]) };
      return;
    }
    if (event.target instanceof Element && event.target.closest('.sheet-fill')) {
      event.preventDefault();
      rest();
      drag.current = 'fill';
      return;
    }
    const hit = hitOf(event.target);
    if (!hit) return;
    event.preventDefault();
    if (session.current) {
      complete();
      if (!store()) return;
    }
    rest();
    const from = event.shiftKey ? clamped(chosen.current, bounds) : undefined;
    if (hit.type === 'all') select(EVERYTHING);
    else if (hit.type === 'column') select(columnsAt(hit.column, from));
    else if (hit.type === 'row') select(rowsAt(hit.row, from));
    else select(cellAt(hit, from));
    drag.current = hit.type === 'cell' ? 'cells' : hit.type === 'row' ? 'rows' : hit.type === 'column' ? 'columns' : null;
  };

  const onMouseOver = (event: MouseEvent) => {
    const hit = drag.current ? hitOf(event.target) : undefined;
    if (!hit || hit.type === 'all') return;
    if (drag.current === 'fill') {
      if (hit.type !== 'cell') return;
      fillTo.current = { row: hit.row, column: hit.column };
      setFilling(fillTo.current);
      return;
    }
    if (drag.current === 'cells' && hit.type === 'cell') select(cellAt(hit, chosen.current));
    if (drag.current === 'rows' && hit.type !== 'column') select(rowsAt(hit.row, chosen.current));
    if (drag.current === 'columns' && hit.type !== 'row') select(columnsAt(hit.column, chosen.current));
  };

  const fitColumns = (column: number) => {
    const several = (current.kind === 'columns' || current.kind === 'all') && column >= range.left && column <= range.right;
    const fitting = several ? visible.slice(range.left, range.right + 1) : visible.slice(column, column + 1);
    const context = document.createElement('canvas').getContext('2d');
    const grid = table.current;
    if (!context || !grid) return;
    const heading = getComputedStyle(grid.querySelector('thead th[data-c]') ?? grid).fontFamily;
    const body = getComputedStyle(grid).fontFamily;
    const next = { ...view.widths };
    for (const index of fitting) {
      const field = sheet.columns[index];
      if (!field) continue;
      context.font = `700 12px ${heading}`;
      const least = context.measureText(field.name).width + (field.key ? KEY_ROOM : 0);
      context.font = `500 ${CELL_FONT}px ${body}`;
      const texts = (function* () {
        for (const row of sheet.rows) {
          const held = sheet.value(row, index);
          yield field.list && held !== null ? shownList(held) : held;
        }
      })();
      next[field.name] = fitted(widestLine(texts, (line) => context.measureText(line).width + (field.list ? LIST_ROOM : 0), least));
    }
    update({ widths: next });
  };

  const onDblClick = (event: MouseEvent) => {
    const resizer = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-resize]') : null;
    if (resizer) fitColumns(Number(resizer.dataset.resize));
    else if (hitOf(event.target)?.type === 'cell') begin('edit');
  };

  const keep = (next: readonly number[]) => {
    const at = activeRow === undefined ? -1 : next.indexOf(activeRow);
    select(cellAt({ row: Math.max(0, at), column: focus.column }));
    wanted.current = true;
  };

  const showChanged = (on: boolean) => {
    setChangedOnly(on);
    keep(listed(sheet, on, veiled));
  };

  const keyOrder = () => {
    sheet.keyOrder();
    keep(shownRows());
    rest();
  };

  const hide = () => {
    const names = hideable.map((index) => sheet.columns[index]?.name ?? '');
    select(cellAt({ row: focus.row, column: Math.min(range.left, visible.length - names.length - 1) }));
    wanted.current = true;
    cover([...hidden, ...names]);
    rest();
  };

  const show = () => {
    const column = activeColumn === undefined ? 0 : activeColumn;
    select(cellAt({ row: focus.row, column }));
    wanted.current = true;
    cover([]);
    rest();
  };

  const turn = (direction: 1 | -1) => {
    const element = scroller.current;
    const left = turned(shape, across, direction);
    if (!element || left === undefined) return;
    element.scrollLeft = left * scale;
    settle();
  };

  const edges = (row: number, column: number) => (row === range.top ? ' et' : '') + (row === range.bottom ? ' eb' : '') + (column === range.left ? ' el' : '') + (column === range.right ? ' er' : '');

  return (
    <div class="sheet-view">
      <Toolbar>
        <Tool icon={Undo2} label="Undo" keys={written('undo', mac)} disabled={editing || !sheet.canUndo} onClick={undo} />
        <Tool icon={Redo2} label="Redo" keys={written('redo', mac)} disabled={editing || !sheet.canRedo} onClick={redo} />
        <span class="sheet-rule" />
        <Tool icon={Plus} label="Add row" disabled={editing} onClick={addRow} />
        <Tool icon={Copy} label="Copy row" disabled={editing || !copiable} onClick={copyRow} />
        <Tool icon={X} label="Delete row" disabled={editing || !deletable} onClick={deleteRow} />
        <span class="sheet-rule" />
        <Tool icon={Eraser} label="Clear" keys={written('clear', mac)} disabled={editing || (fixed && range.top === range.bottom && range.left === range.right)} onClick={clear} />
        <Tool icon={RotateCcw} label="Revert" keys={written('revert', mac)} disabled={editing || !revertable} onClick={revert} />
        <span class="sheet-rule" />
        <Tool icon={ArrowDownToLine} label="Fill down" keys={written('fillDown', mac)} disabled={editing || range.top === range.bottom} onClick={fillDown} />
        <span class="sheet-rule" />
        <Tool icon={Search} label="Find" keys={written('find', mac)} onClick={() => (finding ? closeFind() : setFinding({ box: 'find' }))} />
        {check && <span class="sheet-rule" />}
        {check && <Tool icon={ListChecks} label="Check" busy={checked?.status === 'checking'} disabled={checked?.status === 'checking'} onClick={runCheck} />}
      </Toolbar>
      {finding && <FindBar sheet={sheet} rows={rows} version={version} at={{ position: focus.row, column: activeColumn ?? 0 }} found={found} asked={finding} mac={mac} shown={shownRows} onAsk={(box) => setFinding({ box })} onList={list} hidden={hidden} veiled={() => (latest.current.veiled ? deletedIn(sheet, listed(sheet, changedOnly, false)) : [])} onVeiled={() => veil(false)} onFound={onFound} onGo={goTo} onReplaced={onReplaced} onClose={closeFind} />}
      {checked?.status === 'failed' && checked.version === version && (
        <p class="sheet-refusal">
          <Notice kind="error" role="alert">
            {checked.error.message}
          </Notice>
        </p>
      )}
      <FailureBar count={failures.length} index={failing} failure={failures[failing]?.failure} design={design} refused={objection} onGo={step} />
      <div class="sheet-bar">
        <span class="sheet-name">
          {declared?.name}
          {declared?.key && <span class="sheet-key">KEY</span>}
          <span class="sheet-type">{declared?.field.type}</span>
        </span>
        <Shown editing={editing} draft={draft} value={value} mono={json} list={declared?.list ?? false} />
        {was !== null && was !== undefined && (
          <span class={`sheet-was${json ? ' mono' : ''}`} role="status" aria-label="Value in force">
            {declared?.list ? <Blocks value={was} /> : was}
          </span>
        )}
        <button
          type="button"
          {...STAY}
          class="btn btn-xs btn-square btn-ghost"
          aria-label="Show in a larger box"
          title="Show in a larger box"
          disabled={editing || activeRow === undefined || activeColumn === undefined || (value === null && (fixed || !declared?.list))}
          onClick={() => {
            if (activeRow === undefined || activeColumn === undefined) return;
            if (declared?.list) setItemised({ row: activeRow, column: activeColumn, edit: !fixed });
            else setBoxed({ row: activeRow, column: activeColumn, text: json ? formatJson(value ?? '') : (value ?? ''), edit: false });
          }}
        >
          <Maximize2 size={12} aria-hidden="true" />
        </button>
      </div>
      <div class="sheet-frame">
        <div class="sheet-scroller" ref={scroller} onScroll={onScroll}>
          <div class="sheet-canvas" style={{ width: `${shape.total}px`, zoom: scale }}>
            {/* biome-ignore lint/a11y/useKeyWithMouseEvents: a drag is a mouse gesture, and Shift with the arrow keys selects the same range */}
            <table
              ref={table}
              // biome-ignore lint/a11y/noNoninteractiveElementToInteractiveRole: a grid is a table that takes the keyboard, and the frozen headings need a real table
              role="grid"
              tabIndex={0}
              aria-label={sheet.entity?.name ?? 'Sheet'}
              aria-rowcount={rows.length + 1}
              aria-colcount={visible.length + 1}
              aria-multiselectable="true"
              aria-activedescendant={activeDrawn ? activeId : undefined}
              style={{ width: `${shape.total}px` }}
              onKeyDown={onKeyDown}
              onMouseDown={onMouseDown}
              onMouseOver={onMouseOver}
              onDblClick={onDblClick}
            >
              <colgroup>
                <col style={{ width: `${shape.marker}px` }} />
                {visible.map((index, column) => (
                  <col key={index} style={{ width: `${widths[column]}px` }} />
                ))}
              </colgroup>
              <thead>
                <tr aria-rowindex={1}>
                  <th class="corner">
                    <button type="button" data-all="" tabIndex={-1} aria-label="Select all" />
                  </th>
                  {visible.map((index, column) => {
                    const { name, key } = sheet.columns[index] ?? { name: '', key: false };
                    const lit = column >= range.left && column <= range.right;
                    return (
                      <th key={index} scope="col" data-c={column} aria-label={name} class={(stuck[column] ? 'frozen' : '') + (lit ? ' lit' : '')} style={stuck[column]}>
                        <span class="sheet-label">{name}</span>
                        {key && <span class="sheet-key">KEY</span>}
                        <button type="button" class="sheet-resizer" data-resize={column} tabIndex={-1} aria-label={`Resize ${name}`} />
                      </th>
                    );
                  })}
                </tr>
              </thead>
              <tbody>
                <tr class="spacer" style={{ height: `${tops[drawn.start] ?? 0}px` }}>
                  <td colSpan={visible.length + 1} />
                </tr>
                {rows.slice(drawn.start, drawn.end).map((row, offset) => {
                  const position = drawn.start + offset;
                  const cells = sheet.cells(row);
                  const within = position >= range.top && position <= range.bottom;
                  const status = sheet.status(row);
                  const failed = sheet.rowFailure(row) !== undefined;
                  return (
                    <tr key={row} data-status={status} data-failing={failed ? '' : undefined} aria-rowindex={position + 2} style={{ height: `${(tops[position + 1] ?? 0) - (tops[position] ?? 0)}px` }}>
                      <th scope="row" data-r={position} aria-invalid={failed ? 'true' : undefined} class={(within ? 'lit' : '') + (failed ? ' failing' : '')}>
                        {status !== 'inForce' && <span class={`sheet-mark ${status}`} role="img" aria-label={MARKS[status]} />}
                        {position + 1}
                      </th>
                      {visible.map((index, column) => {
                        const chosen = within && holds(range, position, column);
                        const active = position === focus.row && column === focus.column;
                        const held = cells[index] ?? null;
                        const list = sheet.columns[index]?.list === true;
                        const kind = list ? (held === null ? '' : ' array') : sheet.columns[index]?.kind === 'json' ? ' json' : '';
                        const state = sheet.isChanged(row, index) ? 'typed' : 'grey';
                        const failing = sheet.failure(row, index) !== undefined;
                        const corner = handled && position === range.bottom && column === range.right;
                        const ahead = preview !== undefined && !chosen && holds(preview, position, column);
                        return (
                          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a cell of a table with the grid role is a gridcell
                          <td
                            key={index}
                            id={active ? activeId : undefined}
                            data-r={position}
                            data-c={column}
                            aria-selected={chosen ? 'true' : undefined}
                            aria-readonly={sheet.isReadOnly(row, index) ? 'true' : undefined}
                            aria-invalid={failing ? 'true' : undefined}
                            class={state + kind + (failing ? ' failing' : '') + (stuck[column] ? ' frozen' : '') + (chosen ? ` selected${edges(position, column)}` : '') + (active ? ' active' : '') + (corner ? ' corner' : '') + (ahead ? ' filling' : '') + (lit.has(position * found.width + index) ? ' found' : '')}
                            style={stuck[column]}
                          >
                            {list && held !== null ? shownList(held) : held}
                            {corner && <button type="button" class="sheet-fill" tabIndex={-1} aria-label="Fill" />}
                          </td>
                        );
                      })}
                    </tr>
                  );
                })}
                <tr class="spacer" style={{ height: `${(tops[rows.length] ?? 0) - (tops[drawn.end] ?? 0)}px` }}>
                  <td colSpan={visible.length + 1} />
                </tr>
              </tbody>
            </table>
            <Editor
              area={area}
              on={editing}
              box={box}
              column={declared}
              suggest={editing ? suggesting() : undefined}
              draft={draft}
              pick={pick}
              refused={refused}
              onKeyDown={onEditKey}
              onInput={onInput}
              onBlur={leave}
              onMouseDown={() => {
                if (session.current) session.current.mode = 'edit';
              }}
              onChoose={choose}
            />
          </div>
        </div>
        <span class={`sheet-shade left${scroll.left > 0 ? ' on' : ''}`} style={{ left: `${shape.edge * scale}px` }} />
        <span class={`sheet-shade right${scroll.left + size.width < shape.total * scale - 1 ? ' on' : ''}`} style={{ right: `${size.bar}px` }} />
        {more.left > 0 && (
          <button type="button" {...STAY} class="sheet-more left" style={{ left: `calc(${shape.edge * scale}px + 0.25rem)` }} aria-label={`${plural(more.left, 'more column')} to the left`} onClick={() => turn(-1)}>
            <ChevronLeft size={12} aria-hidden="true" />
            {more.left}
          </button>
        )}
        {more.right > 0 && (
          <button type="button" {...STAY} class="sheet-more right" style={{ right: `calc(${size.bar}px + 0.25rem)` }} aria-label={`${plural(more.right, 'more column')} to the right`} onClick={() => turn(1)}>
            {more.right}
            <ChevronRight size={12} aria-hidden="true" />
          </button>
        )}
      </div>
      <div class="sheet-foot" onMouseDownCapture={leave}>
        <span class="sheet-tally">
          {rows.length.toLocaleString()} {rows.length === 1 ? 'row' : 'rows'}
        </span>
        <label class="sheet-switch">
          <input type="checkbox" role="switch" {...STAY} class="toggle toggle-sm" checked={changedOnly} aria-checked={changedOnly} onChange={(event) => showChanged(event.currentTarget.checked)} />
          Changed rows only
        </label>
        <label class="sheet-switch">
          <input type="checkbox" role="switch" {...STAY} class="toggle toggle-sm" checked={view.freeze} aria-checked={view.freeze} onChange={(event) => update({ freeze: event.currentTarget.checked })} />
          Freeze keys
        </label>
        <span class="sheet-rule" />
        <button type="button" {...STAY} class="btn btn-sm btn-ghost" disabled={sheet.counts.added === 0} onClick={keyOrder}>
          <ArrowDownAZ size={ICON} aria-hidden="true" />
          Key order
        </button>
        <span class="sheet-rule" />
        <button type="button" {...STAY} class="btn btn-sm btn-ghost" disabled={hideable.length === 0 || hideable.length === visible.length} onClick={hide}>
          <EyeOff size={ICON} aria-hidden="true" />
          {hideable.length > 1 ? `Hide ${hideable.length} columns` : 'Hide column'}
        </button>
        {hidden.length > 0 && (
          <button type="button" {...STAY} class="btn btn-sm btn-ghost" title={hidden.join(', ')} onClick={show}>
            <Eye size={ICON} aria-hidden="true" />
            Show {hidden.length} hidden
          </button>
        )}
        {(veiled || deleted > 0) && (
          <button
            type="button"
            {...STAY}
            class="btn btn-sm btn-ghost"
            onClick={() => {
              veil(!veiled);
              rest();
            }}
          >
            {veiled ? <Eye size={ICON} aria-hidden="true" /> : <EyeOff size={ICON} aria-hidden="true" />}
            {veiled ? 'Show' : 'Hide'} {plural(deleted, 'deleted row')}
          </button>
        )}
        <span class="sheet-gap" />
        {pasted && (
          <span class="sheet-pasted" role="status" aria-label="Pasted">
            {pasted.written.toLocaleString()} of {pasted.cells.toLocaleString()} {pasted.cells === 1 ? 'cell' : 'cells'} pasted
          </span>
        )}
        {barred && (
          <span class="sheet-pasted" role="status" aria-label="Refused">
            {refusal(barred)}
          </span>
        )}
        {checked?.status === 'passed' && checked.version === version && failures.length === 0 && (
          <span class="sheet-checked" role="status" aria-label="Checked">
            0 failures
          </span>
        )}
        {replaced && (
          <span class="sheet-pasted" role="status" aria-label="Replaced">
            {replaced.written.toLocaleString()} of {replaced.cells.toLocaleString()} {replaced.cells === 1 ? 'cell' : 'cells'} replaced
          </span>
        )}
        <button type="button" {...STAY} class="btn btn-sm btn-square btn-ghost" aria-label="Keyboard shortcuts" title={`Keyboard shortcuts (${written('shortcuts', mac)})`} onClick={list}>
          <Keyboard size={ICON} aria-hidden="true" />
        </button>
        <span class="sheet-zoom">
          <button type="button" {...STAY} class="btn btn-sm btn-square btn-ghost" aria-label="Zoom out" title="Zoom out" disabled={view.zoom === ZOOMS[0]} onClick={() => update({ zoom: zoomFrom(view.zoom, -1) })}>
            <ZoomOut size={ICON} aria-hidden="true" />
          </button>
          <button type="button" {...STAY} class="btn btn-sm btn-ghost sheet-level" aria-label={`Zoom ${view.zoom}%, reset to 100%`} title="Reset to 100%" onClick={() => update({ zoom: 100 })}>
            {view.zoom}%
          </button>
          <button type="button" {...STAY} class="btn btn-sm btn-square btn-ghost" aria-label="Zoom in" title="Zoom in" disabled={view.zoom === ZOOMS.at(-1)} onClick={() => update({ zoom: zoomFrom(view.zoom, 1) })}>
            <ZoomIn size={ICON} aria-hidden="true" />
          </button>
        </span>
      </div>
      {boxed && declared && <ValueBox heading={declared.name} type={declared.field.type} text={boxed.text} mono={json} mac={mac} onSave={boxed.edit ? saveBox : undefined} onClose={() => setBoxed(null)} />}
      {itemised && declared && <ListBox heading={declared.name} type={declared.field.type} value={sheet.value(itemised.row, itemised.column)} typed={itemised.typed} allowed={declared.allowed} mac={mac} onSave={itemised.edit ? saveList : undefined} onClose={() => setItemised(null)} />}
      {listing && <ShortcutsBox mac={mac} onClose={closeList} />}
      {warned && <UnwantedBox found={warned.found} onPaste={settleUnwanted} onCancel={() => settleUnwanted()} />}
    </div>
  );
}

function Shown({ editing, draft, value, mono, list }: { editing: boolean; draft: Signal<string>; value: Cell; mono: boolean; list: boolean }) {
  return (
    <span class={`sheet-value${mono ? ' mono' : ''}`} role="status" aria-label="Selected cell">
      {editing ? draft.value : list ? <Blocks value={value} /> : (value ?? '')}
    </span>
  );
}

function Blocks({ value }: { value: Cell }) {
  if (value === null) return null;
  return (
    <span class="sheet-blocks">
      <Brackets size={12} aria-hidden="true" />
      {readList(value).map((item, index) => (
        <span key={index} class={item === null ? 'sheet-block null' : item === '' ? 'sheet-block blank' : 'sheet-block'}>
          {shownItem(item)}
        </span>
      ))}
    </span>
  );
}
