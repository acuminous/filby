import { render } from 'preact';

import '@fontsource-variable/ibm-plex-sans/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '../../../../src/styles.css';
import { checkSheet } from '../../../../src/workbook/check';
import { SheetView } from '../../../../src/workbook/grid';
import type { Sheet } from '../../../../src/workbook/sheet';
import { wideSheet } from '../wide';

type Checked = { rows: number; bytes: number; built: number; marked: number; failures: number };

declare global {
  interface Window {
    sheet: Sheet;
    checked?: Checked;
  }
}

const NOTES = 3;
const LABEL = 26;

const query = new URLSearchParams(location.search);
const sheet = wideSheet(Number(query.get('rows') ?? 100_000));

if (query.get('changes') !== 'none' && sheet.size > 60) {
  sheet.edit([
    { row: 2, column: LABEL, value: 'typed over' },
    { row: 2, column: NOTES, value: 'two typed\nlines' },
    { row: 40, column: LABEL, value: null },
    { row: sheet.size - 3, column: LABEL, value: 'near the end' },
  ]);
  sheet.deleteRows([5]);
  const [first, second] = sheet.addRows(7, 2).added;
  sheet.edit([
    { row: first ?? 0, column: 0, value: 'P000001' },
    { row: first ?? 0, column: 1, value: '2030' },
    { row: second ?? 0, column: 0, value: 'P000000' },
    { row: second ?? 0, column: 1, value: '2020' },
  ]);
}

window.sheet = sheet;

const failing = Number(query.get('failing') ?? 0);

async function check() {
  const started = performance.now();
  const sizes = { rows: 0, bytes: 0, built: 0, answered: 0 };
  const failures = await checkSheet(sheet, {
    zone: 'Europe/London',
    effective: new Date('2027-06-01T00:00:00Z'),
    send: async (rows) => {
      Object.assign(sizes, { rows: rows.rows.length, bytes: new Blob([JSON.stringify(rows)]).size, built: performance.now() - started });
      const answer = { failures: rows.rows.flatMap((_, row) => (failing > 0 && row % failing === 0 ? [{ row, field: 'Price 1', message: 'invalid input syntax for type numeric: "dear"' }] : [])) };
      sizes.answered = performance.now();
      return answer;
    },
  });
  window.checked = { rows: sizes.rows, bytes: sizes.bytes, built: sizes.built, marked: performance.now() - sizes.answered, failures };
}

render(
  <div style={{ height: '100vh', padding: '0.75rem 1rem 0.5rem', boxSizing: 'border-box' }}>
    <SheetView sheet={sheet} {...(query.has('failing') && { check: { run: () => void check() } })} />
  </div>,
  document.getElementById('app') as HTMLElement,
);
