import { describe, expect, it } from 'vitest';

import { apiQuery, arrange, canonical, keyQuery, openIn, partIn, recordsQuery, toggle, viewIn, withPart, withView } from '../src/address';
import { filter } from './projectionFixtures';

const PARAMETERS = [filter('code', 'equals'), filter('region', 'in'), filter('berths', 'range')];

function query(text: string) {
  return new URLSearchParams(text);
}

describe('address', () => {
  it('reads the view, which is the table unless the address names another', () => {
    expect(viewIn(query(''))).toBe('table');
    expect(viewIn(query('fby_view=json'))).toBe('json');
    expect(viewIn(query('fby_view=csv'))).toBe('csv');
    expect(viewIn(query('fby_view=xml'))).toBe('table');
  });

  it('names a view in the address, and leaves the table out', () => {
    expect(String(withView(query('code=DC'), 'json'))).toBe('code=DC&fby_view=json');
    expect(String(withView(query('code=DC&fby_view=json'), 'csv'))).toBe('code=DC&fby_view=csv');
    expect(String(withView(query('code=DC&fby_view=json'), 'table'))).toBe('code=DC');
  });

  it("reads which of an entity's two tables is on screen, which is the aggregate unless the address names the delta", () => {
    expect(partIn(query(''))).toBe('aggregate');
    expect(partIn(query('fby_part=delta'))).toBe('delta');
    expect(partIn(query('fby_part=aggregate'))).toBe('aggregate');
    expect(partIn(query('fby_part=totals'))).toBe('aggregate');
    expect(partIn(query('fby_view=json'))).toBe('aggregate');
  });

  it('names the delta in the address, and leaves the aggregate out', () => {
    expect(String(withPart(query('code=DC'), 'delta'))).toBe('code=DC&fby_part=delta');
    expect(String(withPart(query('code=DC&fby_part=delta'), 'aggregate'))).toBe('code=DC');
    expect(String(withPart(query('code=DC&fby_part=aggregate'), 'aggregate'))).toBe('code=DC');
    expect(String(withView(query('code=DC'), 'csv'))).toBe('code=DC&fby_view=csv');
  });

  it("builds the query an entity's change sets take, which is its key filters alone", () => {
    expect(String(keyQuery(query('fby_part=delta&fby_view=csv&region=Wales&fby_page=2&code=DC&fby_page_size=50&fby_format=csv&fby_change_set_id=9'), PARAMETERS))).toBe('code=DC&region=Wales');
    expect(String(keyQuery(query('fby_part=delta'), PARAMETERS))).toBe('');
    expect(String(keyQuery(query('colour=red&code=DC'), PARAMETERS))).toBe('code=DC&colour=red');
  });

  it("builds the query an entity's records take, which is its key filters and the paging", () => {
    expect(String(recordsQuery(query('fby_part=delta&fby_page_size=50&code=DC&fby_page=2&fby_after=%5B%22DC%22%5D&fby_format=csv&fby_change_set_id=9'), PARAMETERS))).toBe('code=DC&fby_after=%5B%22DC%22%5D&fby_page_size=50');
  });

  it("takes the format of an entity's records from the view, and not from the address", () => {
    const address = query('fby_view=csv&code=DC&fby_before=%5B%22GA%22%5D&fby_format=json');
    expect(String(recordsQuery(address, PARAMETERS, 'csv'))).toBe('code=DC&fby_before=%5B%22GA%22%5D&fby_format=csv');
    expect(String(recordsQuery(address, PARAMETERS, 'json'))).toBe('code=DC&fby_before=%5B%22GA%22%5D');
    expect(String(recordsQuery(address, PARAMETERS, 'table'))).toBe('code=DC&fby_before=%5B%22GA%22%5D');
  });

  it('reads the open rows', () => {
    expect(openIn(query('fby_open=0&fby_open=0.models.1'))).toEqual(['0', '0.models.1']);
    expect(openIn(query(''))).toEqual([]);
  });

  it('opens a row, and closes it with every row beneath it', () => {
    expect(toggle(['1'], '0')).toEqual(['1', '0']);
    expect(toggle(['0', '1'], '0.models.2')).toEqual(['0', '1', '0.models.2']);
    expect(toggle(['0', '0.models.2', '0.models.2.offers.0', '01', '1'], '0')).toEqual(['01', '1']);
  });

  it('orders a query as filters in declared order, anything else, paging, then the view and the open rows', () => {
    const jumbled = query('fby_open=1&fby_view=json&fby_page_size=3&colour=red&berths_to=6&fby_page=2&region=Wales&berths_from=4&region=Scotland&code=DC');
    expect(String(arrange(jumbled, PARAMETERS))).toBe('code=DC&region=Wales&region=Scotland&berths_from=4&berths_to=6&colour=red&fby_page=2&fby_page_size=3&fby_view=json&fby_open=1');
  });

  it("puts which of an entity's tables is on screen before its view", () => {
    expect(String(arrange(query('fby_view=csv&fby_part=delta&fby_page=2&code=DC'), PARAMETERS))).toBe('code=DC&fby_page=2&fby_part=delta&fby_view=csv');
  });

  it('puts the key a page of records starts after or ends before in front of the paging', () => {
    expect(String(arrange(query('fby_part=delta&fby_page_size=3&fby_page=2&fby_after=%5B%22DC%22%5D&code=DC'), PARAMETERS))).toBe('code=DC&fby_after=%5B%22DC%22%5D&fby_page=2&fby_page_size=3&fby_part=delta');
    expect(String(arrange(query('fby_page=2&fby_before=%5B%22DC%22%5D'), PARAMETERS))).toBe('fby_before=%5B%22DC%22%5D&fby_page=2');
  });

  it('builds the query Filby takes, without the view or the open rows', () => {
    expect(String(apiQuery(query('fby_open=1&fby_page=2&code=DC')))).toBe('code=DC&fby_page=2');
    expect(String(apiQuery(query('fby_view=json&code=DC')))).toBe('code=DC');
    expect(String(apiQuery(query('fby_part=delta&code=DC')))).toBe('code=DC&fby_part=delta');
  });

  it('takes the change set from the path and the format from the view, whatever the query says', () => {
    expect(String(apiQuery(query('fby_format=csv&fby_change_set_id=9&code=DC')))).toBe('code=DC');
    expect(String(apiQuery(query('fby_format=json&fby_view=csv')))).toBe('fby_format=csv');
  });

  it('asks Filby for CSV in the CSV view', () => {
    expect(String(apiQuery(query('fby_view=csv&fby_page=2&code=DC')))).toBe('code=DC&fby_format=csv&fby_page=2');
  });

  it('sends Filby the first value of a parameter that takes one value, which is the value the page shows', () => {
    expect(String(apiQuery(query('fby_page=3&code=DC&fby_page=2&fby_page_size=5&fby_page=3&fby_page_size=10&fby_at=b&fby_at=a')))).toBe('code=DC&fby_at=b&fby_page=3&fby_page_size=5');
    expect(String(apiQuery(query('fby_view=csv&fby_format=json&fby_format=csv&fby_change_set_id=7&fby_change_set_id=3')))).toBe('fby_format=csv');
    expect(String(recordsQuery(query('fby_after=a&code=DC&fby_after=b&fby_page_size=5&fby_page_size=10&fby_format=json&fby_format=json&fby_change_set_id=7&fby_change_set_id=3'), PARAMETERS, 'csv'))).toBe('code=DC&fby_after=a&fby_page_size=5&fby_format=csv');
  });

  it('builds the query Filby takes in alphabetical order, whatever the order of the address', () => {
    const expected = 'berths_from=4&berths_to=6&code=DC&fby_exclude=park&fby_exclude=seasons&fby_page=2&fby_page_size=3&region=Scotland&region=Wales';
    expect(String(apiQuery(query('code=DC&region=Wales&region=Scotland&berths_from=4&berths_to=6&fby_exclude=seasons&fby_exclude=park&fby_page=2&fby_page_size=3&fby_view=json&fby_open=1')))).toBe(expected);
    expect(String(apiQuery(query('fby_open=1&fby_page_size=3&region=Scotland&fby_exclude=park&berths_to=6&fby_page=2&region=Wales&berths_from=4&fby_exclude=seasons&code=DC&fby_view=json')))).toBe(expected);
  });

  describe('canonical order', () => {
    it('sorts parameters by name', () => {
      expect(String(canonical(query('type=standard&fby_page=2&above=0.1&fby_change_set_id=3')))).toBe('above=0.1&fby_change_set_id=3&fby_page=2&type=standard');
    });

    it('sorts the values of a repeated parameter', () => {
      expect(String(canonical(query('region=Wales&code=DC&region=England&region=Scotland')))).toBe('code=DC&region=England&region=Scotland&region=Wales');
    });

    it('sends a repeated value once', () => {
      expect(String(canonical(query('region=Wales&region=Scotland&region=Wales&code=DC&code=DC')))).toBe('code=DC&region=Scotland&region=Wales');
    });

    it('keeps the same value under different names', () => {
      expect(String(canonical(query('to=4&from=4')))).toBe('from=4&to=4');
    });

    it('compares names and values as plain text, with upper case before lower case', () => {
      expect(String(canonical(query('region=wales&region=Wales&region=10&region=9&b=1&B=1&a=1')))).toBe('B=1&a=1&b=1&region=10&region=9&region=Wales&region=wales');
    });

    it('compares names and values after decoding', () => {
      expect(String(canonical(query('%62=1&a=1&region=%57ales&region=Scotland')))).toBe('a=1&b=1&region=Scotland&region=Wales');
      expect(String(canonical(query('region=%C3%89ire&region=Wales')))).toBe('region=Wales&region=%C3%89ire');
    });

    it('writes one encoding', () => {
      expect(String(canonical(query('name=Devon%20Cliffs&name=Devon+Cliffs')))).toBe('name=Devon+Cliffs');
      expect(String(canonical(query('name=a%2Bb&at=2021-04-05T00%3A30%3A00%2B01%3A00')))).toBe(String(canonical(query('at=2021-04-05T00:30:00%2B01:00&name=a%2bb'))));
      expect(String(canonical(query('name=a%2Bb')))).toBe('name=a%2Bb');
    });

    it('sorts the values of a Filby parameter that may be repeated, and sends a repeated value once', () => {
      expect(String(canonical(query('fby_include=b&fby_exclude=d&fby_include=a&fby_include=b&fby_exclude=c')))).toBe('fby_exclude=c&fby_exclude=d&fby_include=a&fby_include=b');
    });

    it('keeps an empty value and an empty query', () => {
      expect(String(canonical(query('b=&a')))).toBe('a=&b=');
      expect(String(canonical(query('')))).toBe('');
    });
  });
});
