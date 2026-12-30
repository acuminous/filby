import { ArrowDownAZ, ChevronLeft, ChevronRight, Eye, EyeOff, Maximize2, ZoomIn, ZoomOut } from 'lucide-preact';
import { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'preact/hooks';

import { plural } from '../../format';
import type { Sheet } from '../sheet';
import { formatJson } from '../values';
import { WIDTH, NARROWEST, fitted, offScreen, revealed, shapeOf, turned, widestLine } from './columns';
import './grid.css';
import { HEAD, LINE, RowLines, drawnAt, linesOf, pageFrom } from './rows';
import { EVERYTHING, START, type Selected, cellAt, clamped, columnsAt, holds, isMac, moveFor, moved, rangeOf, rowsAt } from './selection';
import { ValueBox } from './ValueBox';
import { type View, ZOOMS, readView, writeView, zoomFrom } from './view';

type Hit = { type: 'all' } | { type: 'cell'; row: number; column: number } | { type: 'row'; row: number } | { type: 'column'; column: number };

const ICON = 14;
const CELL_FONT = 13;
const KEY_ROOM = 34;

const STAY = { onMouseDown: (event: MouseEvent) => event.preventDefault() };

const ids = new WeakMap<Sheet, number>();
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

export function SheetView({ sheet }: { sheet: Sheet }) {
  const id = idOf(sheet);
  return <Grid key={id} id={id} sheet={sheet} />;
}

function Grid({ sheet, id }: { sheet: Sheet; id: number }) {
  const scroller = useRef<HTMLDivElement>(null);
  const table = useRef<HTMLTableElement>(null);
  const frame = useRef<number | null>(null);
  const drag = useRef<'cells' | 'rows' | 'columns' | null>(null);
  const resize = useRef<{ name: string; from: number; width: number; now?: number } | null>(null);
  const wanted = useRef(false);
  const [, redraw] = useState(0);
  const [view, setView] = useState(() => readView(sheet.entity, sheet.columns));
  const [changedOnly, setChangedOnly] = useState(false);
  const [selected, setSelected] = useState(START);
  const chosen = useRef(selected);
  const [scroll, setScroll] = useState({ top: 0, left: 0 });
  const [size, setSize] = useState({ width: 0, height: 0, bar: 0 });
  const [resizing, setResizing] = useState<{ name: string; width: number } | null>(null);
  const [boxed, setBoxed] = useState(false);

  const mac = isMac(navigator.platform);
  const scale = view.zoom / 100;
  const visible = useMemo(() => sheet.columns.flatMap(({ name }, index) => (view.hidden.includes(name) ? [] : [index])), [sheet, view.hidden]);
  const tall = useMemo(() => visible.filter((index) => sheet.columns[index]?.kind !== 'json' || sheet.columns[index]?.list), [sheet, visible]);
  const lines = useMemo(() => new RowLines(), [tall]);
  const rows = changedOnly ? sheet.changedRows() : sheet.rows;
  const tops = useMemo(() => lines.tops(rows, (row) => linesOf(sheet.cells(row), tall)), [lines, rows, sheet.version]);
  const widths = visible.map((index) => {
    const name = sheet.columns[index]?.name ?? '';
    return resizing?.name === name ? resizing.width : (view.widths[name] ?? WIDTH);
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
  const height = Math.min(size.height, innerHeight) / scale;
  const drawn = drawnAt(tops, scroll.top / scale - HEAD, height);
  const across = { left: scroll.left / scale, width: size.width / scale };
  const more = offScreen(shape, across);
  const activeId = `sheet-${id}-active`;
  const activeDrawn = activeRow !== undefined && focus.row >= drawn.start && focus.row < drawn.end;
  const hideable = current.kind === 'rows' || current.kind === 'all' ? [] : visible.slice(range.left, range.right + 1).filter((index) => !sheet.columns[index]?.key);
  const stuck = widths.map((_, column) => (column < shape.frozen ? { left: `${shape.lefts[column]}px` } : undefined));

  const latest = useRef({ scale, view });
  latest.current = { scale, view };

  const update = (patch: Partial<View>) => {
    const next = { ...latest.current.view, ...patch };
    latest.current.view = next;
    setView(next);
    writeView(sheet.entity, next);
  };

  const rest = () => table.current?.focus({ preventScroll: true });

  const select = (next: Selected) => {
    chosen.current = next;
    setSelected(next);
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

  useEffect(
    () =>
      sheet.subscribe((change) => {
        lines.forget(change.rows);
        redraw((count) => count + 1);
      }),
    [sheet, lines],
  );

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
      drag.current = null;
      resize.current = null;
      if (held?.now === undefined) return;
      update({ widths: { ...latest.current.view.widths, [held.name]: Math.round(held.now) } });
      setResizing(null);
    };
    addEventListener('mousemove', move);
    addEventListener('mouseup', up);
    return () => {
      removeEventListener('mousemove', move);
      removeEventListener('mouseup', up);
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

  const onKeyDown = (event: KeyboardEvent) => {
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
      resize.current = { name, from: event.clientX, width: view.widths[name] ?? WIDTH };
      return;
    }
    const hit = hitOf(event.target);
    if (!hit) return;
    event.preventDefault();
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
        for (const row of sheet.rows) yield sheet.value(row, index);
      })();
      next[field.name] = fitted(widestLine(texts, (line) => context.measureText(line).width, least));
    }
    update({ widths: next });
  };

  const onDblClick = (event: MouseEvent) => {
    const resizer = event.target instanceof Element ? event.target.closest<HTMLElement>('[data-resize]') : null;
    if (resizer) fitColumns(Number(resizer.dataset.resize));
  };

  const keep = (next: readonly number[]) => {
    const at = activeRow === undefined ? -1 : next.indexOf(activeRow);
    select(cellAt({ row: Math.max(0, at), column: focus.column }));
    wanted.current = true;
  };

  const showChanged = (on: boolean) => {
    setChangedOnly(on);
    keep(on ? sheet.changedRows() : sheet.rows);
  };

  const keyOrder = () => {
    sheet.keyOrder();
    keep(changedOnly ? sheet.changedRows() : sheet.rows);
    rest();
  };

  const hide = () => {
    const names = hideable.map((index) => sheet.columns[index]?.name ?? '');
    select(cellAt({ row: focus.row, column: Math.min(range.left, visible.length - names.length - 1) }));
    wanted.current = true;
    update({ hidden: [...view.hidden, ...names] });
    rest();
  };

  const show = () => {
    const column = activeColumn === undefined ? 0 : activeColumn;
    select(cellAt({ row: focus.row, column }));
    wanted.current = true;
    update({ hidden: [] });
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
      <div class="sheet-bar">
        <span class="sheet-name">
          {declared?.name}
          {declared?.key && <span class="sheet-key">KEY</span>}
          <span class="sheet-type">{declared?.field.type}</span>
        </span>
        <span class={`sheet-value${json ? ' mono' : ''}`} role="status" aria-label="Selected cell">
          {value ?? ''}
        </span>
        <button type="button" {...STAY} class="btn btn-xs btn-square btn-ghost" aria-label="Show in a larger box" title="Show in a larger box" disabled={value === null} onClick={() => setBoxed(true)}>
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
                  return (
                    <tr key={row} data-status={sheet.status(row)} aria-rowindex={position + 2} style={{ height: `${(tops[position + 1] ?? 0) - (tops[position] ?? 0)}px` }}>
                      <th scope="row" data-r={position} class={within ? 'lit' : ''}>
                        {position + 1}
                      </th>
                      {visible.map((index, column) => {
                        const chosen = within && holds(range, position, column);
                        const active = position === focus.row && column === focus.column;
                        const kind = sheet.columns[index]?.kind === 'json' && !sheet.columns[index]?.list ? ' json' : '';
                        const state = sheet.isChanged(row, index) ? 'typed' : 'grey';
                        return (
                          // biome-ignore lint/a11y/useAriaPropsSupportedByRole: a cell of a table with the grid role is a gridcell
                          <td
                            key={index}
                            id={active ? activeId : undefined}
                            data-r={position}
                            data-c={column}
                            aria-selected={chosen ? 'true' : undefined}
                            class={state + kind + (stuck[column] ? ' frozen' : '') + (chosen ? ` selected${edges(position, column)}` : '') + (active ? ' active' : '')}
                            style={stuck[column]}
                          >
                            {cells[index]}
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
      <div class="sheet-foot">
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
        {view.hidden.length > 0 && (
          <button type="button" {...STAY} class="btn btn-sm btn-ghost" title={view.hidden.join(', ')} onClick={show}>
            <Eye size={ICON} aria-hidden="true" />
            Show {view.hidden.length} hidden
          </button>
        )}
        <span class="sheet-gap" />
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
      {boxed && declared && <ValueBox heading={declared.name} type={declared.field.type} text={json ? formatJson(value ?? '') : (value ?? '')} mono={json} onClose={() => setBoxed(false)} />}
    </div>
  );
}
