import type { Document, EntityDeclaration, EnumDeclaration, Reference } from '../types';
import { type Cell, type Column, type Failure, type Line, columnsOf, comparable, compareCells, enteredCell, failureOf, normalise, same, shownCell, storedFailure, toCell } from './values';

export type Selection = { rows: readonly number[] | 'all'; columns: readonly number[] | 'all' };

export type Status = 'inForce' | 'added' | 'changed' | 'deleted';

export type Origin = 'typed' | 'pasted';

export type CellEdit = { row: number; column: number; value: string | null };

export type Refusal = { row: number; column: number; reason: 'key' | 'deleted' | 'enum' | 'json' | 'time'; message?: string };

export type Change = { rows: ReadonlySet<number>; cells: readonly { row: number; column: number }[]; structure: boolean; added: readonly number[]; refused: readonly Refusal[]; marked: boolean };

export type CellFailure = { row: number; column: number; failure: Failure };

export type Failed = { row: number; column?: number; failure: Failure };

export type Counts = { added: number; changed: number; deleted: number };

export type Written = { set: { row: number; cells: readonly Cell[] }[]; deleted: { row: number; key: Cell[] }[] };

export type StoredSheet = {
  changed: { key: string[]; cells: Record<string, Cell> }[];
  deleted: string[][];
  added: { after: string[] | null; cells: Record<string, string> }[];
};

export type SheetOptions = { entity: Pick<EntityDeclaration, 'fields'> & Partial<Reference>; enums: EnumDeclaration[]; zone?: string };

type Run = { after: number | null; rows: { row: number; cells: Cell[] }[] };

type Op = { type: 'cell'; row: number; column: number; before: Cell; after: Cell } | { type: 'rows'; present: boolean; run: Run } | { type: 'deleted'; row: number; deleted: boolean };

type Step = { ops: Op[]; rows: Set<number>; cells: { row: number; column: number }[]; structure: boolean; added: number[]; refused: Refusal[]; marked: boolean };


const newStep = (): Step => ({ ops: [], rows: new Set(), cells: [], structure: false, added: [], refused: [], marked: false });

function joined(first: Failure, second: Failure): Failure {
  const lines = [...linesOf(first), ...linesOf(second)];
  return { kind: first.kind, message: `${first.message}\n${second.message}`, ...(lines.some(({ check }) => check !== undefined) && { lines }) };
}

function linesOf({ message, check, lines }: Failure): readonly Line[] {
  return lines ?? [{ message, ...(check !== undefined && { check }) }];
}

export class Sheet {
  readonly columns: readonly Column[];
  readonly keyCount: number;
  readonly entity: Reference | undefined;

  #base: Cell[][] = [];
  #order: number[] = [];
  #edits = new Map<number, Map<number, Cell>>();
  #added = new Map<number, Cell[]>();
  #deleted = new Set<number>();
  #keys = new Map<string, number | Set<number>>();
  #duplicates = new Set<number>();
  #failing = new Map<number, Map<number, Failure>>();
  #failingCells = 0;
  #marks = new Map<number, Map<number, Failure>>();
  #rowMarks = new Map<number, Failure>();
  #stored = new Map<number, Map<number, Failure>>();
  #listed: { version: number; failures: readonly Failed[] } | undefined;
  #checks = 0;
  #judged: number[];
  #changed: number[] | undefined = [];
  #done: Op[][] = [];
  #undone: Op[][] = [];
  #step: Step | undefined;
  #listeners = new Set<(change: Change) => void>();
  #nextAdded = -1;
  #loading = true;
  #version = 0;
  #content = 0;
  #zone: string;

  constructor({ entity, enums, zone = 'UTC' }: SheetOptions) {
    this.#zone = zone;
    this.columns = columnsOf(entity, enums);
    this.keyCount = this.columns.filter(({ key }) => key).length;
    this.entity = entity.name !== undefined && entity.version !== undefined ? { name: entity.name, version: entity.version } : undefined;
    this.#judged = this.columns.flatMap((column, index) => (column.allowed || column.kind === 'json' ? [index] : []));
  }

  get loading() {
    return this.#loading;
  }

  get version() {
    return this.#version;
  }

  get content() {
    return this.#content;
  }

  get rows(): readonly number[] {
    return this.#order;
  }

  get size() {
    return this.#order.length;
  }

  get counts(): Counts {
    return { added: this.#added.size, changed: this.#edits.size, deleted: this.#deleted.size };
  }

  get failureCount() {
    return this.failures().length;
  }

  get stopping() {
    let idle = 0;
    for (const [row, columns] of this.#stored) for (const column of columns.keys()) if (this.#standing(row, column) && !this.#isWritten(row, column)) idle++;
    return this.failureCount - idle;
  }

  get checks() {
    return this.#checks;
  }

  get canUndo() {
    return this.#done.length > 0;
  }

  get canRedo() {
    return this.#undone.length > 0;
  }

  subscribe(listener: (change: Change) => void) {
    this.#listeners.add(listener);
    return () => {
      this.#listeners.delete(listener);
    };
  }

  append(records: readonly Document[]): Change {
    if (!this.#loading) throw new Error('The sheet has finished loading');
    return this.#unrecorded((step) => {
      for (const record of records) {
        const cells = this.columns.map((column) => shownCell(column, toCell(column, record[column.name]), this.#zone));
        const row = this.#base.length;
        this.#base.push(cells);
        this.#order.push(row);
        this.#index(row, cells);
        const stored = new Map(this.columns.flatMap((column, index): [number, Failure][] => {
          const failure = storedFailure(column, cells[index] ?? null);
          return failure ? [[index, failure]] : [];
        }));
        if (stored.size > 0) this.#stored.set(row, stored);
      }
      step.structure = records.length > 0;
    });
  }

  finish(): Change {
    this.#loading = false;
    this.#version++;
    return this.#unrecorded(() => {});
  }

  rezone(zone: string): Change {
    return this.#unrecorded((step) => {
      if (zone === this.#zone) return;
      this.#zone = zone;
      const zoned = this.columns.flatMap((column, index) => (column.zoned ? [{ column, index }] : []));
      if (zoned.length === 0) return;
      for (const cells of this.#base) for (const { column, index } of zoned) cells[index] = shownCell(column, cells[index] ?? null, zone);
      step.structure = this.#base.length > 0;
    });
  }

  has(row: number) {
    return this.#cellsOf(row) !== undefined;
  }

  positionOf(row: number) {
    return this.#order.indexOf(row);
  }

  status(row: number): Status {
    if (row < 0) return 'added';
    if (this.#deleted.has(row)) return 'deleted';
    return this.#edits.has(row) ? 'changed' : 'inForce';
  }

  value(row: number, column: number): Cell {
    const typed = this.#edits.get(row)?.get(column);
    return typed !== undefined ? typed : (this.#cellsOf(row)?.[column] ?? null);
  }

  inForce(row: number, column: number): Cell | undefined {
    return row < 0 ? undefined : (this.#base[row]?.[column] ?? null);
  }

  cells(row: number): readonly Cell[] {
    const cells = this.#cellsOf(row) ?? [];
    const typed = this.#edits.get(row);
    if (!typed) return cells;
    const merged = [...cells];
    for (const [column, value] of typed) merged[column] = value;
    return merged;
  }

  isChanged(row: number, column: number) {
    return row < 0 ? this.#added.has(row) : (this.#edits.get(row)?.has(column) ?? false);
  }

  isReadOnly(row: number, column: number) {
    return this.#deleted.has(row) || (row >= 0 && column < this.keyCount);
  }

  isDuplicate(row: number) {
    return this.#duplicates.has(row);
  }

  failure(row: number, column: number): Failure | undefined {
    return this.#failing.get(row)?.get(column) ?? this.#marks.get(row)?.get(column) ?? this.#standing(row, column) ?? (column < this.keyCount && this.#duplicates.has(row) ? this.#duplicate(row) : undefined);
  }

  rowFailure(row: number): Failure | undefined {
    return this.#rowMarks.get(row);
  }

  failures(): readonly Failed[] {
    if (this.#listed?.version === this.#version) return this.#listed.failures;
    const failures: Failed[] = [];
    if (this.#failingCells + this.#duplicates.size + this.#marks.size + this.#rowMarks.size + this.#stored.size > 0) {
      for (const row of this.#order) {
        const [failing, marks, whole] = [this.#failing.get(row), this.#marks.get(row), this.#rowMarks.get(row)];
        const duplicate = this.#duplicates.has(row);
        const stored = [...(this.#stored.get(row)?.keys() ?? [])].filter((column) => this.#standing(row, column));
        if (!failing && !marks && !whole && !duplicate && stored.length === 0) continue;
        const columns = new Set([...(failing?.keys() ?? []), ...(marks?.keys() ?? []), ...stored, ...(duplicate ? Array.from({ length: this.keyCount }, (_, column) => column) : [])]);
        for (const column of [...columns].sort((a, b) => a - b)) failures.push({ row, column, failure: this.failure(row, column) as Failure });
        if (whole) failures.push({ row, failure: whole });
      }
    }
    this.#listed = { version: this.#version, failures };
    return failures;
  }

  mark(failed: readonly Failed[]): Change {
    return this.#unrecorded((step) => {
      for (const row of [...this.#marks.keys(), ...this.#rowMarks.keys()]) step.rows.add(row);
      this.#marks.clear();
      this.#rowMarks.clear();
      for (const { row, column, failure } of failed) {
        if (!this.has(row) || (column !== undefined && (this.#deleted.has(row) || !this.columns[column]))) continue;
        const [cells, whole] = [this.#marks.get(row), this.#rowMarks.get(row)];
        if (column === undefined) this.#rowMarks.set(row, whole ? joined(whole, failure) : failure);
        else if (cells) cells.set(column, failure);
        else this.#marks.set(row, new Map([[column, failure]]));
        step.rows.add(row);
      }
      this.#checks++;
      this.#listed = undefined;
      step.marked = true;
    });
  }

  failed(): CellFailure[] {
    const failures: CellFailure[] = [];
    for (const [row, columns] of this.#failing) for (const [column, failure] of columns) failures.push({ row, column, failure });
    for (const row of this.#duplicates) for (let column = 0; column < this.keyCount; column++) failures.push({ row, column, failure: this.#duplicate(row) });
    for (const [row, columns] of this.#stored) {
      for (const [column, failure] of columns) if (this.#standing(row, column) && this.#isWritten(row, column) && !this.#failing.get(row)?.has(column)) failures.push({ row, column, failure });
    }
    return failures;
  }

  check(): CellFailure[] | undefined {
    if (this.#loading) return undefined;
    const failures = this.failed();
    for (const [row, cells] of this.#added) {
      for (let column = 0; column < this.keyCount; column++) {
        if (cells[column] === null) failures.push({ row, column, failure: { kind: 'nullKey', message: `${this.columns[column]?.label} needs a value.` } });
      }
    }
    return failures;
  }

  changedRows(): readonly number[] {
    this.#changed ??= this.#order.filter((row) => row < 0 || this.#edits.has(row) || this.#deleted.has(row));
    return this.#changed;
  }

  written(): Written {
    const written: Written = { set: [], deleted: [] };
    for (const row of this.changedRows()) {
      if (this.#deleted.has(row)) written.deleted.push({ row, key: this.cells(row).slice(0, this.keyCount) });
      else written.set.push({ row, cells: this.cells(row) });
    }
    return written;
  }

  reversed(): Written {
    const reversed: Written = { set: [], deleted: [] };
    for (const row of this.changedRows()) {
      if (row < 0) reversed.deleted.push({ row, key: this.cells(row).slice(0, this.keyCount) });
      else reversed.set.push({ row, cells: this.#base[row] ?? [] });
    }
    return reversed;
  }

  transact(act: () => void): Change {
    if (this.#step) {
      act();
      return this.#step;
    }
    const step = newStep();
    this.#step = step;
    try {
      act();
    } finally {
      this.#step = undefined;
      if (step.ops.length > 0) {
        this.#done.push(step.ops);
        this.#undone = [];
      }
    }
    return this.#publish(step);
  }

  edit(edits: readonly CellEdit[], origin: Origin = 'typed'): Change {
    return this.transact(() => {
      for (const { row, column, value } of edits) this.#set(row, column, value, origin);
    });
  }

  clear({ rows, columns }: Selection): Change {
    return this.transact(() => {
      for (const row of rows === 'all' ? [...this.#order] : rows) {
        for (const column of columns === 'all' ? this.columns.keys() : columns) if (!this.isReadOnly(row, column)) this.#set(row, column, null, 'typed');
      }
    });
  }

  addRows(after: number | null, count = 1): Change {
    return this.transact(() => {
      this.#insertBlank(after, count);
    });
  }

  copyRows(rows: readonly number[]): Change {
    return this.transact(() => {
      const copied = rows.filter((row) => this.has(row));
      const last = copied.at(-1);
      if (last !== undefined) this.#insert({ after: last, rows: copied.map((row) => ({ row: this.#nextAdded--, cells: [...this.cells(row)] })) });
    });
  }

  deleteRows(rows: readonly number[]): Change {
    return this.transact(() => {
      const gone = new Set<number>();
      for (const row of rows) {
        if (row < 0) gone.add(row);
        else if (this.#base[row] && !this.#deleted.has(row)) {
          for (const column of [...(this.#edits.get(row)?.keys() ?? [])]) this.#write(row, column, this.#base[row]?.[column] ?? null);
          this.#setDeleted(row, true);
        }
      }
      this.#remove(gone);
    });
  }

  canRevert({ rows, columns }: Selection) {
    const whole = this.#whole(columns);
    const edited = (typed: Map<number, Cell> | undefined) => typed !== undefined && (whole || (columns as readonly number[]).some((column) => typed.has(column)));
    if (rows !== 'all') return rows.some((row) => (row < 0 ? whole && this.#added.has(row) : this.#deleted.has(row) || edited(this.#edits.get(row))));
    if (this.#deleted.size > 0 || (whole && this.#added.size > 0)) return true;
    for (const typed of this.#edits.values()) if (edited(typed)) return true;
    return false;
  }

  revert({ rows, columns }: Selection): Change {
    return this.transact(() => {
      const whole = this.#whole(columns);
      const gone = new Set<number>();
      for (const row of rows === 'all' ? [...this.#edits.keys(), ...this.#deleted, ...this.#added.keys()] : rows) {
        if (row < 0) {
          if (whole) gone.add(row);
          continue;
        }
        if (this.#deleted.has(row)) this.#setDeleted(row, false);
        const typed = this.#edits.get(row);
        if (!typed) continue;
        for (const column of whole ? [...typed.keys()] : (columns as readonly number[])) if (typed.has(column)) this.#write(row, column, this.#base[row]?.[column] ?? null);
      }
      this.#remove(gone);
    });
  }

  paste({ rows, column }: { rows: readonly number[]; column: number }, block: readonly (readonly string[])[]): Change {
    return this.transact(() => {
      const extra = block.length - rows.length;
      const targets = extra > 0 ? [...rows, ...this.#insertBlank(rows.at(-1) ?? this.#order.at(-1) ?? null, extra)] : rows;
      for (const [down, line] of block.entries()) {
        const row = targets[down];
        if (row !== undefined) for (const [across, text] of line.entries()) this.#set(row, column + across, text, 'pasted');
      }
    });
  }

  keyOrder(): Change {
    return this.#unrecorded((step) => {
      const inForce: number[] = [];
      const keyed: number[] = [];
      const loose: number[] = [];
      for (const row of this.#order) {
        if (row >= 0) inForce.push(row);
        else if (this.#keyOf(this.#cellsOf(row) ?? []) === undefined) loose.push(row);
        else keyed.push(row);
      }
      keyed.sort((a, b) => this.#compare(a, b));
      const slots = new Map<number, number[]>();
      for (const row of keyed) {
        const slot = this.#slot(inForce, row);
        const held = slots.get(slot);
        if (held) held.push(row);
        else slots.set(slot, [row]);
      }
      const order: number[] = [];
      inForce.forEach((row, index) => {
        for (const added of slots.get(index) ?? []) order.push(added);
        order.push(row);
      });
      for (const added of slots.get(inForce.length) ?? []) order.push(added);
      for (const added of loose) order.push(added);
      this.#order = order;
      this.#changed = undefined;
      step.structure = true;
    });
  }

  undo(): Change {
    const ops = this.#done.pop();
    if (!ops) return newStep();
    this.#undone.push(ops);
    return this.#unrecorded(() => this.#replay(ops.toReversed(), false));
  }

  redo(): Change {
    const ops = this.#undone.pop();
    if (!ops) return newStep();
    this.#done.push(ops);
    return this.#unrecorded(() => this.#replay(ops, true));
  }

  stored(): StoredSheet {
    const stored: StoredSheet = { changed: [], deleted: [], added: [] };
    const keyOf = (row: number) => (this.#base[row] ?? []).slice(0, this.keyCount).map((cell) => cell ?? '');
    for (const [row, typed] of this.#edits) stored.changed.push({ key: keyOf(row), cells: Object.fromEntries([...typed].map(([column, value]) => [this.columns[column]?.name, value])) });
    for (const row of this.#deleted) stored.deleted.push(keyOf(row));
    if (this.#added.size === 0) return stored;
    let after: string[] | null = null;
    for (const row of this.#order) {
      if (row >= 0) after = keyOf(row);
      else stored.added.push({ after, cells: Object.fromEntries((this.#added.get(row) ?? []).flatMap((cell, column) => (cell === null ? [] : [[this.columns[column]?.name, cell]]))) });
    }
    return stored;
  }

  restore(stored: StoredSheet) {
    if (this.#loading) throw new Error('The sheet is still loading');
    let unplaced = 0;
    const columnOf = new Map(this.columns.map(({ name }, index) => [name, index]));
    const find = (key: readonly string[]) => {
      const held = this.#keys.get(this.#keyOf(key) ?? '');
      const row = typeof held === 'number' ? held : [...(held ?? [])].find((other) => other >= 0);
      return row !== undefined && row >= 0 ? row : undefined;
    };
    const fill = (row: number, cells: Record<string, Cell>) => {
      for (const [name, value] of Object.entries(cells)) {
        const column = columnOf.get(name);
        if (column === undefined) unplaced++;
        else this.#set(row, column, value, 'pasted');
      }
    };
    this.transact(() => {
      for (const { key, cells } of stored.changed) {
        const row = find(key);
        if (row === undefined) unplaced++;
        else fill(row, cells);
      }
      for (const key of stored.deleted) {
        const row = find(key);
        if (row === undefined) unplaced++;
        else this.#setDeleted(row, true);
      }
      const runs = new Map<number | null, Record<string, string>[]>();
      for (const { after, cells } of stored.added) {
        const anchor = after === null ? null : (find(after) ?? this.#order.at(-1) ?? null);
        const run = runs.get(anchor);
        if (run) run.push(cells);
        else runs.set(anchor, [cells]);
      }
      for (const [row, cells] of this.#insertRuns(runs)) fill(row, cells);
    });
    this.#done = [];
    this.#undone = [];
    return unplaced;
  }

  #standing(row: number, column: number) {
    return this.#edits.get(row)?.has(column) ? undefined : this.#stored.get(row)?.get(column);
  }

  #isWritten(row: number, column: number) {
    return this.#deleted.has(row) ? column < this.keyCount : this.#edits.has(row);
  }

  #cellsOf(row: number) {
    return row < 0 ? this.#added.get(row) : this.#base[row];
  }

  #whole(columns: Selection['columns']) {
    return columns === 'all' || new Set(columns).size === this.columns.length;
  }

  #now() {
    if (!this.#step) throw new Error('No step is open');
    return this.#step;
  }

  #unrecorded(act: (step: Step) => void): Change {
    if (this.#step) throw new Error('A step is open');
    const step = newStep();
    this.#step = step;
    try {
      act(step);
    } finally {
      this.#step = undefined;
    }
    return this.#publish(step);
  }

  #publish(step: Step): Change {
    if (step.rows.size > 0 || step.structure || step.marked) this.#version++;
    if (!step.marked && (step.rows.size > 0 || step.structure)) this.#content++;
    for (const listener of this.#listeners) listener(step);
    return step;
  }

  #replay(ops: readonly Op[], forward: boolean) {
    const gone = new Set<number>();
    const removeGone = () => {
      this.#remove(gone);
      gone.clear();
    };
    for (const op of ops) {
      if (op.type === 'rows' && op.present !== forward) {
        for (const { row } of op.run.rows) gone.add(row);
        continue;
      }
      removeGone();
      if (op.type === 'cell') this.#write(op.row, op.column, forward ? op.after : op.before);
      else if (op.type === 'deleted') this.#setDeleted(op.row, op.deleted === forward);
      else this.#insert(op.run);
    }
    removeGone();
  }

  #set(row: number, column: number, text: string | null, origin: Origin) {
    const declared = this.columns[column];
    if (!declared || !this.has(row)) return;
    const step = this.#now();
    const entered = enteredCell(declared, normalise(declared, text), this.#zone);
    const fixed = this.#deleted.has(row) ? 'deleted' : row >= 0 && declared.key ? 'key' : undefined;
    if ('refused' in entered) {
      step.refused.push({ row, column, reason: fixed ?? 'time', message: entered.refused });
      return;
    }
    const { value } = entered;
    if (fixed) {
      if (!same(declared, this.value(row, column), value)) step.refused.push({ row, column, reason: fixed });
      return;
    }
    const failure = origin === 'typed' ? failureOf(declared, value) : undefined;
    if (failure && (failure.kind === 'enum' || failure.kind === 'json')) step.refused.push({ row, column, reason: failure.kind, message: failure.message });
    else this.#write(row, column, value);
  }

  #write(row: number, column: number, value: Cell) {
    const declared = this.columns[column];
    const cells = this.#cellsOf(row);
    if (!declared || !cells) return;
    const before = this.value(row, column);
    if (row < 0) {
      if (before === value) return;
      if (declared.key) this.#unindex(row, cells);
      cells[column] = value;
      if (declared.key) this.#index(row, cells);
    } else {
      const typed = this.#edits.get(row);
      if (same(declared, cells[column] ?? null, value)) {
        if (!typed?.delete(column)) return;
        if (typed.size === 0) {
          this.#edits.delete(row);
          this.#changed = undefined;
        }
      } else if (before === value) return;
      else if (typed) typed.set(column, value);
      else {
        this.#edits.set(row, new Map([[column, value]]));
        this.#changed = undefined;
      }
    }
    this.#judge(row, column, declared);
    this.#unmark(row, column);
    const step = this.#now();
    step.ops.push({ type: 'cell', row, column, before, after: this.value(row, column) });
    step.rows.add(row);
    step.cells.push({ row, column });
  }

  #judge(row: number, column: number, declared: Column) {
    const failure = this.isChanged(row, column) ? failureOf(declared, this.value(row, column)) : undefined;
    const failing = this.#failing.get(row);
    if (failing?.delete(column)) this.#failingCells--;
    if (failing?.size === 0) this.#failing.delete(row);
    if (!failure) return;
    this.#failingCells++;
    if (failing) failing.set(column, failure);
    else this.#failing.set(row, new Map([[column, failure]]));
  }

  #unmark(row: number, column?: number) {
    this.#rowMarks.delete(row);
    const marks = this.#marks.get(row);
    if (column === undefined || (marks?.delete(column) && marks.size === 0)) this.#marks.delete(row);
  }

  #setDeleted(row: number, deleted: boolean) {
    if (this.#deleted.has(row) === deleted) return;
    if (deleted) this.#deleted.add(row);
    else this.#deleted.delete(row);
    this.#unmark(row);
    this.#changed = undefined;
    const step = this.#now();
    step.ops.push({ type: 'deleted', row, deleted });
    step.rows.add(row);
  }

  #insertBlank(after: number | null, count: number) {
    const rows = Array.from({ length: count }, () => ({ row: this.#nextAdded--, cells: this.columns.map((): Cell => null) }));
    if (count > 0) this.#insert({ after, rows });
    return rows.map(({ row }) => row);
  }

  #insertRuns<T>(runs: ReadonlyMap<number | null, readonly T[]>) {
    const step = this.#now();
    const inserted: [number, T][] = [];
    const order: number[] = [];
    const place = (anchor: number | null) => {
      for (const held of runs.get(anchor) ?? []) {
        const row = this.#nextAdded--;
        this.#added.set(
          row,
          this.columns.map((): Cell => null),
        );
        order.push(row);
        inserted.push([row, held]);
        step.rows.add(row);
        step.added.push(row);
      }
    };
    place(null);
    for (const row of this.#order) {
      order.push(row);
      place(row);
    }
    if (inserted.length === 0) return inserted;
    this.#order = order;
    this.#changed = undefined;
    step.structure = true;
    return inserted;
  }

  #insert(run: Run) {
    const step = this.#now();
    const found = run.after === null ? -1 : this.#order.indexOf(run.after);
    const at = run.after !== null && found === -1 ? this.#order.length : found + 1;
    this.#order = this.#order.slice(0, at).concat(
      run.rows.map(({ row }) => row),
      this.#order.slice(at),
    );
    for (const { row, cells } of run.rows) {
      const held = [...cells];
      this.#added.set(row, held);
      this.#index(row, held);
      for (const column of this.#judged) {
        const declared = this.columns[column];
        if (declared && held[column] !== null) this.#judge(row, column, declared);
      }
      step.rows.add(row);
      step.added.push(row);
    }
    this.#changed = undefined;
    step.structure = true;
    step.ops.push({ type: 'rows', present: true, run: { after: run.after, rows: run.rows.map(({ row, cells }) => ({ row, cells: [...cells] })) } });
  }

  #remove(rows: ReadonlySet<number>) {
    if (rows.size === 0) return;
    const step = this.#now();
    const kept: number[] = [];
    let run: Run | undefined;
    for (const row of this.#order) {
      const cells = rows.has(row) ? this.#added.get(row) : undefined;
      if (!cells) {
        kept.push(row);
        run = undefined;
        continue;
      }
      if (!run) {
        run = { after: kept.at(-1) ?? null, rows: [] };
        step.ops.push({ type: 'rows', present: false, run });
      }
      run.rows.push({ row, cells: [...cells] });
      this.#unindex(row, cells);
      this.#failingCells -= this.#failing.get(row)?.size ?? 0;
      this.#failing.delete(row);
      this.#unmark(row);
      this.#added.delete(row);
      step.rows.add(row);
    }
    if (kept.length === this.#order.length) return;
    this.#order = kept;
    this.#changed = undefined;
    step.structure = true;
  }

  #duplicate(row: number): Failure {
    const cells = this.#cellsOf(row) ?? [];
    const key = this.columns.slice(0, this.keyCount).map(({ label }, index) => `${label} '${cells[index] ?? ''}'`);
    return { kind: 'duplicate', message: `${key.map((part, index) => (index === 0 ? part : `${index === 1 ? 'with' : 'and'} ${part}`)).join(' ')} is in more than one row of this change set.` };
  }

  #keyOf(cells: readonly Cell[]) {
    if (this.keyCount === 0) return undefined;
    const parts: string[] = [];
    for (let index = 0; index < this.keyCount; index++) {
      const cell = cells[index];
      const declared = this.columns[index];
      if (cell === null || cell === undefined || !declared) return undefined;
      parts.push(comparable(declared, cell));
    }
    return parts.join('\u0000');
  }

  #index(row: number, cells: readonly Cell[]) {
    const key = this.#keyOf(cells);
    if (key === undefined) return;
    const held = this.#keys.get(key);
    if (held === undefined) this.#keys.set(key, row);
    else if (typeof held === 'number') {
      this.#keys.set(key, new Set([held, row]));
      this.#mark(held, true);
      this.#mark(row, true);
    } else {
      held.add(row);
      this.#mark(row, true);
    }
  }

  #unindex(row: number, cells: readonly Cell[]) {
    const key = this.#keyOf(cells);
    if (key === undefined) return;
    const held = this.#keys.get(key);
    if (held === row) this.#keys.delete(key);
    if (held === undefined || typeof held === 'number') return;
    held.delete(row);
    this.#mark(row, false);
    if (held.size > 1) return;
    for (const last of held) {
      this.#keys.set(key, last);
      this.#mark(last, false);
    }
  }

  #mark(row: number, duplicate: boolean) {
    if (duplicate) this.#duplicates.add(row);
    else this.#duplicates.delete(row);
    this.#step?.rows.add(row);
  }

  #compare(a: number, b: number) {
    const [left, right] = [this.#cellsOf(a) ?? [], this.#cellsOf(b) ?? []];
    for (let index = 0; index < this.keyCount; index++) {
      const declared = this.columns[index];
      const order = declared ? compareCells(declared, left[index] ?? '', right[index] ?? '') : 0;
      if (order !== 0) return order;
    }
    return 0;
  }

  #slot(inForce: readonly number[], row: number) {
    let low = 0;
    let high = inForce.length;
    while (low < high) {
      const middle = (low + high) >> 1;
      const other = inForce[middle];
      if (other !== undefined && this.#compare(other, row) <= 0) low = middle + 1;
      else high = middle;
    }
    return low;
  }
}
