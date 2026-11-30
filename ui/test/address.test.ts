import { describe, expect, it } from 'vitest';

import { apiQuery, arrange, keyQuery, openIn, partIn, recordsQuery, toggle, viewIn, withPart, withView } from '../src/address';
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
    expect(String(recordsQuery(query('fby_part=delta&fby_page_size=50&code=DC&fby_page=2&fby_format=csv&fby_change_set_id=9'), PARAMETERS))).toBe('code=DC&fby_page=2&fby_page_size=50');
  });

  it("takes the format of an entity's records from the view, and not from the address", () => {
    const address = query('fby_view=csv&code=DC&fby_page=2&fby_format=json');
    expect(String(recordsQuery(address, PARAMETERS, 'csv'))).toBe('code=DC&fby_page=2&fby_format=csv');
    expect(String(recordsQuery(address, PARAMETERS, 'json'))).toBe('code=DC&fby_page=2');
    expect(String(recordsQuery(address, PARAMETERS, 'table'))).toBe('code=DC&fby_page=2');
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

  it('builds the query Filby takes, without the view or the open rows', () => {
    expect(String(apiQuery(query('fby_open=1&fby_page=2&code=DC'), PARAMETERS))).toBe('code=DC&fby_page=2');
    expect(String(apiQuery(query('fby_view=json&code=DC'), PARAMETERS))).toBe('code=DC');
    expect(String(apiQuery(query('fby_part=delta&code=DC'), PARAMETERS))).toBe('code=DC&fby_part=delta');
  });

  it('takes the change set from the path and the format from the view, whatever the query says', () => {
    expect(String(apiQuery(query('fby_format=csv&fby_change_set_id=9&code=DC'), PARAMETERS))).toBe('code=DC');
    expect(String(apiQuery(query('fby_format=json&fby_view=csv'), PARAMETERS))).toBe('fby_format=csv');
  });

  it('asks Filby for CSV in the CSV view', () => {
    expect(String(apiQuery(query('fby_view=csv&fby_page=2&code=DC'), PARAMETERS))).toBe('code=DC&fby_page=2&fby_format=csv');
  });
});
