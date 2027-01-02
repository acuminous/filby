import type { Failed, Sheet } from './sheet';
import type { Cell } from './values';

export type Ending = { effective: Date; description: string };

export type Workbook = { effective: Date; others?: readonly Sheet[]; until?: Ending };

export type Written = { fields: string[]; rows: Cell[][]; deleted?: Cell[][] };

export type Restored = Pick<Written, 'rows' | 'deleted'>;

export type Other = Written & { name: string; version: number; until?: Restored };

export type Rows = Written & { effective: string; compare: false; others?: Other[]; until?: Restored & { effective: string; description: string } };

export type Unchecked = { name: string; version: number };

export type Answer = { failures: { row: number; field?: string; message: string; check?: string; until?: boolean }[]; unchecked?: Unchecked[] };

export type CheckOptions = Workbook & { send: (rows: Rows) => Promise<Answer> };

export function requestOf(sheet: Sheet, { effective, others = [], until }: Workbook): { rows: number[]; restored: number[]; body: Rows } {
  const { set, deleted } = sheet.written();
  const back = sheet.reversed();
  const written = others.flatMap((other) => (other.entity && other.changedRows().length > 0 ? [{ name: other.entity.name, version: other.entity.version, ...writtenOf(other), ...(until && { until: restoredOf(other) }) }] : []));
  return {
    rows: [...set, ...deleted].map(({ row }) => row),
    restored: [...back.set, ...back.deleted].map(({ row }) => row),
    body: {
      effective: effective.toISOString(),
      compare: false,
      ...writtenOf(sheet),
      ...(written.length > 0 && { others: written }),
      ...(until && { until: { effective: until.effective.toISOString(), description: until.description, ...restoredOf(sheet) } }),
    },
  };
}

function writtenOf(sheet: Sheet): Written {
  return { fields: sheet.columns.map(({ name }) => name), ...rowsOf(sheet, sheet.written()) };
}

function restoredOf(sheet: Sheet): Restored {
  return rowsOf(sheet, sheet.reversed());
}

function rowsOf({ columns }: Sheet, { set, deleted }: ReturnType<Sheet['written']>): Restored {
  return { rows: set.map(({ cells }) => columns.map((_, index) => cells[index] ?? null)), ...(deleted.length > 0 && { deleted: deleted.map(({ key }) => key) }) };
}

export async function checkSheet(sheet: Sheet, { send, ...workbook }: CheckOptions): Promise<number> {
  for (;;) {
    const found = sheet.check();
    if (!found) throw new Error('The sheet is still loading');
    const { rows, restored, body } = found.length === 0 ? requestOf(sheet, workbook) : { rows: [], restored: [], body: undefined };
    if (!body || rows.length === 0) {
      sheet.mark(found.filter(({ failure }) => failure.kind === 'nullKey'));
      return sheet.stopping;
    }
    const { version } = sheet;
    const failed = failedIn(sheet, rows, restored, await send(body));
    if (sheet.version !== version) continue;
    sheet.mark(failed);
    return sheet.stopping;
  }
}

function failedIn(sheet: Sheet, rows: readonly number[], restored: readonly number[], answer: Answer): Failed[] {
  const failures = answer?.failures;
  const read = Array.isArray(failures) && failures.every((each) => Number.isInteger(each?.row) && typeof each.message === 'string' && (each.field === undefined || typeof each.field === 'string') && (each.check === undefined || typeof each.check === 'string') && (each.until === undefined || typeof each.until === 'boolean'));
  if (!read) throw new Error('The answer is not a list of failures');
  const columnOf = new Map(sheet.columns.map(({ name }, index) => [name, index]));
  return failures.flatMap(({ row, field, message, check, until }) => {
    const [found, column] = until ? [restored[row], undefined] : [rows[row], field === undefined ? undefined : columnOf.get(field)];
    return found === undefined ? [] : [{ row: found, ...(column !== undefined && { column }), failure: { kind: 'check' as const, message, ...(check !== undefined && { check }) } }];
  });
}
