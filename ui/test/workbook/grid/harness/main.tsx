import { render } from 'preact';

import '@fontsource-variable/ibm-plex-sans/wght.css';
import '@fontsource/ibm-plex-mono/latin-400.css';
import '@fontsource/ibm-plex-mono/latin-500.css';
import '../../../../src/styles.css';
import { SheetView } from '../../../../src/workbook/grid';
import type { Sheet } from '../../../../src/workbook/sheet';
import { wideSheet } from '../wide';

declare global {
  interface Window {
    sheet: Sheet;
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

render(
  <div style={{ height: '100vh', padding: '0.75rem 1rem 0.5rem', boxSizing: 'border-box' }}>
    <SheetView sheet={sheet} />
  </div>,
  document.getElementById('app') as HTMLElement,
);
