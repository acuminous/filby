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

  it('should keep the values of a Filby parameter that takes one value as they were sent', () => {
    eq(canonical('type=a&fby_page=3&fby_page=2&fby_page=3&above=1'), 'above=1&fby_page=3&fby_page=2&fby_page=3&type=a');
    eq(canonical('fby_page_size=9&fby_format=json&fby_page_size=10&fby_format=csv&fby_format=json'), 'fby_format=json&fby_format=csv&fby_format=json&fby_page_size=9&fby_page_size=10');
    eq(canonical('fby_change_set_id=7&fby_at=b&fby_change_set_id=3&fby_at=a'), 'fby_at=b&fby_at=a&fby_change_set_id=7&fby_change_set_id=3');
    eq(canonical('fby_include=b&fby_exclude=d&fby_include=a&fby_include=b&fby_exclude=c'), 'fby_exclude=c&fby_exclude=d&fby_include=a&fby_include=b');
  });

  it('should keep an empty value and an empty query', () => {
    eq(canonical('b=&a'), 'a=&b=');
    eq(canonical(''), '');
  });

  function canonical(query) {
    return canonicalQuery(new URLSearchParams(query));
  }
});
