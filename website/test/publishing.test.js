import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { describe, it } from 'node:test';

import { read } from './dist.js';

const CHANGELOG = 'https://github.com/acuminous/filby/blob/main/framework/CHANGELOG.md';

describe('published addresses', () => {
  for (const file of ['lib/schema.json', 'lib/export/bundle-schema.json']) {
    it(`still serves ${file}`, () => {
      assert.deepEqual(read(file), readFileSync(new URL(`../../framework/${file}`, import.meta.url)));
    });
  }

  it('forwards the old changelog page to GitHub', () => {
    const html = read('CHANGELOG.html').toString();
    assert.ok(html.includes(`<meta http-equiv="refresh" content="0; url=${CHANGELOG}">`));
    assert.ok(html.includes(`<a href="${CHANGELOG}">`));
  });
});
