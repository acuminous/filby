import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { headings, page, text } from './dist.js';

describe('what it solves', () => {
  const html = page('/what-it-solves/');

  it('covers six problems', () => {
    assert.deepEqual(headings(html, 2), [
      'Scheduling changes in advance',
      'Consistency across systems',
      'Keeping copies in sync',
      'Tailored data feeds',
      'Governance and approvals',
      'Backwards compatibility',
    ]);
    assert.ok(text(html).includes('Maintain an audit trail of who proposed and approved each change, and when.'));
  });
});

describe('how it compares', () => {
  const html = page('/how-it-compares/');
  const spoken = (cell) => cell.match(/aria-label="([^"]+)"/)?.[1] ?? text(cell);
  const rows = [...html.matchAll(/<tr[^>]*>([\s\S]*?)<\/tr>/g)].map((row) => [...row[1].matchAll(/<t[hd][^>]*>([\s\S]*?)<\/t[hd]>/g)].map((cell) => spoken(cell[1])));

  it('compares Filby with four kinds of product', () => {
    assert.deepEqual(rows, [
      ['', 'Filby', 'PIM', 'CMS', 'CRM', 'CDP'],
      ['Schedule changes for any date', 'Yes', 'Varies', 'Often basic', 'Varies', 'No'],
      ['Preview them before they go live', 'Yes', 'Varies', 'Pages only', 'No', 'No'],
      ['Approve them, with a full history', 'Yes', 'Varies', 'Pages only', 'Varies', 'No'],
      ['Look up what applied in the past', 'Yes', 'Varies', 'Page versions', 'Customer history', 'Customer history'],
    ]);
  });

  it('says when to choose each', () => {
    assert.deepEqual(headings(html, 2), ['PIM', 'CMS', 'CRM', 'CDP', 'What Filby can do for your product data', 'Choose Filby if', 'Choose a regular PIM if']);
  });
});
