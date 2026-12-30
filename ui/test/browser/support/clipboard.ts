import type { Page } from '@playwright/test';

import { sheet } from './cells.js';
import type { Cells } from './dictionary.js';

export function asSpreadsheetWrites(cells: Cells) {
  return `${cells.map((row) => row.map((cell) => (/["\t\n]/.test(cell) ? `"${cell.replaceAll('"', '""')}"` : cell)).join('\t')).join('\r\n')}\r\n`;
}

export function cellsIn(text: string): Cells {
  return text.split('\n').map((line) => line.split('\t'));
}

export function paste(page: Page, text: string) {
  return sheet(page).evaluate((grid, text) => {
    const clipboardData = new DataTransfer();
    clipboardData.setData('text/plain', text);
    grid.dispatchEvent(new ClipboardEvent('paste', { clipboardData, bubbles: true, cancelable: true }));
  }, text);
}

export function take(page: Page, how: 'copy' | 'cut') {
  return sheet(page).evaluate((grid, how) => {
    const clipboardData = new DataTransfer();
    grid.dispatchEvent(new ClipboardEvent(how, { clipboardData, bubbles: true, cancelable: true }));
    return clipboardData.getData('text/plain');
  }, how);
}
