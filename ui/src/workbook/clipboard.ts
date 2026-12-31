import type { Cell } from './values';

const QUOTED = /"((?:[^"]|"")*)"(?=[\t\n]|$)/y;
const PLAIN = /[^\t\n]*/y;

export function formatClipboard(rows: readonly (readonly Cell[])[]) {
  const text = rows.map((row) => row.map(formatCell).join('\t')).join('\n');
  return rows.length > 0 && (text === '' || text.endsWith('\n')) ? `${text}\n` : text;
}

function formatCell(cell: Cell) {
  if (cell === null) return '';
  return /^"|[\t\n\r]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell;
}

export function parseClipboard(text: string): string[][] {
  const body = text.replace(/\r\n?/g, '\n').replace(/\n$/, '');
  const rows: string[][] = [];
  let row: string[] = [];
  let at = 0;
  while (at <= body.length) {
    QUOTED.lastIndex = at;
    const quoted = body.charAt(at) === '"' ? QUOTED.exec(body) : null;
    if (quoted) {
      row.push((quoted[1] ?? '').replaceAll('""', '"'));
      at = QUOTED.lastIndex;
    } else {
      PLAIN.lastIndex = at;
      row.push(PLAIN.exec(body)?.[0] ?? '');
      at = PLAIN.lastIndex;
    }
    if (body.charAt(at) !== '\t') {
      rows.push(row);
      row = [];
    }
    at++;
  }
  return rows;
}
