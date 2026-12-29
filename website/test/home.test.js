import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { FAQS } from '../src/faqs.js';
import { headings, page, text } from './dist.js';

const html = page('/');

describe('home', () => {
  it('introduces Filby', () => {
    const words = text(html);
    assert.ok(words.includes('Filby is an open source PIM with a neat trick up its sleeve. It lets you publish next season’s product catalogue today, without replacing this season’s or losing last season’s.'));
    assert.ok(words.includes('Your website can show customers what’s on offer next summer. Your reservations team can check what’s included this weekend. Your analytics team can compare prices and product ranges year on year.'));
    assert.deepEqual(headings(html, 2), ['Queue future changes. Review past ones.', 'Control every change', 'Test every release', 'Frequently asked questions']);
  });

  it('answers the eight questions', () => {
    assert.deepEqual(FAQS.map(({ question }) => question), [
      'Who manages the data?',
      'How is Filby different from a CMS?',
      'What does Filby cost?',
      'Does Filby replace our PIM or CMS?',
      'Does every system get the same data?',
      'Will our systems know about changes?',
      'What does Filby need to run?',
      'Who was Filby?',
    ]);
    for (const { question, answer } of FAQS) {
      assert.ok(headings(html, 3).includes(question));
      assert.ok(html.includes(answer), question);
    }
  });

  it('shows a complete timeline before any script runs', () => {
    assert.match(html, /<output[^>]*id="when"[^>]*>\d{1,2} [A-Z][a-z]+ \d{4}<\/output>/);
    assert.equal(html.match(/<span[^>]*class="[^"]*\bon\b[^"]*"/g).length, 3);
    assert.match(text(html), /What’s coming on 1 [A-Z][a-z]+\?/);
  });

  it('says which kind of system Filby needs to manage changes', () => {
    assert.match(page('/'), /Filby requires an SCM such as GitHub to manage changes\./);
  });
});
