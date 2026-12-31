import { strictEqual as eq } from 'node:assert';
import { describe, it } from 'node:test';

import { canonicalQuery } from '../lib/http/projections/canonical-query.js';

describe('Canonical query', () => {

  it('should sort parameters by name', () => {
    eq(canonical('type=standard&fby_page=2&above=0.1&fby_change_set_id=3'), 'above=0.1&fby_change_set_id=3&fby_page=2&type=standard');
  });

  it('should sort the values of a repeated parameter', () => {
    eq(canonical('region=Wales&code=DC&region=England&region=Scotland'), 'code=DC&region=England&region=Scotland&region=Wales');
  });

  it('should send a repeated value once', () => {
    eq(canonical('region=Wales&region=Scotland&region=Wales&code=DC&code=DC'), 'code=DC&region=Scotland&region=Wales');
  });

  it('should keep the same value under different names', () => {
    eq(canonical('to=4&from=4'), 'from=4&to=4');
  });

  it('should compare names and values as plain text, with upper case before lower case', () => {
    eq(canonical('region=wales&region=Wales&region=10&region=9&b=1&B=1&a=1'), 'B=1&a=1&b=1&region=10&region=9&region=Wales&region=wales');
  });

  it('should compare names and values after decoding', () => {
    eq(canonical('%62=1&a=1&region=%57ales&region=Scotland'), 'a=1&b=1&region=Scotland&region=Wales');
    eq(canonical('region=%C3%89ire&region=Wales'), 'region=Wales&region=%C3%89ire');
  });

  it('should write one encoding', () => {
    eq(canonical('name=Devon%20Cliffs&name=Devon+Cliffs'), 'name=Devon+Cliffs');
    eq(canonical('name=a%2Bb&at=2021-04-05T00%3A30%3A00%2B01%3A00'), canonical('at=2021-04-05T00:30:00%2B01:00&name=a%2bb'));
    eq(canonical('name=a%2Bb'), 'name=a%2Bb');
  });

  it('should sort the values of a Filby parameter that may be repeated, and send a repeated value once', () => {
    eq(canonical('fby_include=b&fby_exclude=d&fby_include=a&fby_include=b&fby_exclude=c'), 'fby_exclude=c&fby_exclude=d&fby_include=a&fby_include=b');
    eq(canonical('fby_include=models.fby_shallow&fby_include=fby_shallow&fby_include=models.fby_shallow'), canonical('fby_include=fby_shallow&fby_include=models.fby_shallow'));
  });

  it('should keep an empty value and an empty query', () => {
    eq(canonical('b=&a'), 'a=&b=');
    eq(canonical(''), '');
  });

  function canonical(query) {
    return canonicalQuery(new URLSearchParams(query));
  }
});
