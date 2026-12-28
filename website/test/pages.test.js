import assert from 'node:assert/strict';
import { describe, it } from 'node:test';

import { GITHUB, ORIGIN, PAGES } from '../src/site.js';
import { headings, page } from './dist.js';

describe('pages', () => {
  for (const { path, title, heading } of PAGES) {
    it(`builds ${path}`, () => {
      const html = page(path);
      assert.deepEqual(headings(html, 1), [heading]);
      assert.ok(html.includes(`<title>${title}</title>`));
      assert.ok(html.includes(`<link rel="canonical" href="${ORIGIN}${path}">`));
      assert.ok(html.includes('<html lang="en-GB"'));
      assert.doesNotMatch(html, /(?:src|href)="https?:\/\/(?!getfilby\.com|github\.com\/acuminous\/filby)/);
    });
  }

  it('leads from each page to the next, and from the last to GitHub', () => {
    const next = PAGES.map(({ path }) => page(path).match(/<a class="next"[^>]*href="([^"]+)"/)?.[1]);
    assert.deepEqual(next, ['/what-it-solves/', '/how-it-compares/', '/how-it-works/', GITHUB]);
  });
});
