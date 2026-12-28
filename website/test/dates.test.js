import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { describe, it } from 'node:test';

import { effectiveDate, isoDate, longDate, monthOffset, season, shortDate, timeline } from '../src/dates.js';

const on = (year, month, day) => new Date(year, month - 1, day, 12);

describe('dates', () => {
  it('takes effect on the first of the month, three months ahead', () => {
    assert.equal(isoDate(effectiveDate(on(2026, 12, 28))), '2027-03-01');
    assert.equal(isoDate(effectiveDate(on(2026, 11, 30))), '2027-02-01');
    assert.equal(isoDate(effectiveDate(on(2027, 1, 31))), '2027-04-01');
    assert.equal(isoDate(effectiveDate(on(2028, 2, 29))), '2028-05-01');
  });

  for (const TZ of ['Pacific/Auckland', 'America/Los_Angeles']) {
    it(`uses the visitor's own date in ${TZ}`, () => {
      const script = `
        import { effectiveDate, isoDate, timeline } from '${new URL('../src/dates.js', import.meta.url)}';
        const late = new Date(2026, 11, 31, 23, 30);
        const early = new Date(2027, 0, 1, 0, 30);
        console.log([late, early].map((now) => isoDate(effectiveDate(now)) + ' ' + isoDate(timeline(now).start)).join());
      `;
      const output = execFileSync(process.execPath, ['--input-type=module', '-e', script], { env: { ...process.env, TZ } });
      assert.equal(output.toString().trim(), '2027-03-01 2025-10-01,2027-04-01 2025-11-01');
    });
  }

  it('names the season', () => {
    const seasons = Array.from({ length: 12 }, (_, month) => season(new Date(Date.UTC(2027, month, 1))));
    assert.deepEqual(seasons, ['Winter', 'Winter', 'Spring', 'Spring', 'Spring', 'Summer', 'Summer', 'Summer', 'Autumn', 'Autumn', 'Autumn', 'Winter']);
  });

  it('formats dates', () => {
    const date = effectiveDate(on(2026, 12, 28));
    assert.equal(longDate(date), '1 March 2027');
    assert.equal(shortDate(date), '1 March');
  });

  it('spans two years around today', () => {
    const range = timeline(on(2026, 12, 28));
    assert.equal(isoDate(range.start), '2025-10-01');
    assert.equal(isoDate(range.end), '2027-10-01');
    assert.equal(range.days, 730);
    assert.equal(range.today, 453);
    assert.equal(range.today - range.lastYear, 365);
    assert.equal(range.next, monthOffset(range, 17));
    assert.equal(monthOffset(range, 0), 0);
    assert.equal(monthOffset(range, 24), range.days);
  });
});
