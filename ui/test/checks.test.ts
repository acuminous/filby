import { describe, expect, it } from 'vitest';

import { conditions } from '../src/checks';

describe('conditions', () => {
  it('starts a line at each OR outside brackets', () => {
    expect(conditions("(kind = 'Price' AND price IS NOT NULL) OR (kind = 'Percent' AND percent IS NOT NULL) or (kind = 'None')")).toEqual(["(kind = 'Price' AND price IS NOT NULL)", "OR (kind = 'Percent' AND percent IS NOT NULL)", "or (kind = 'None')"]);
  });

  it('starts a line at each AND outside brackets when there is no OR outside brackets', () => {
    expect(conditions('price >= 0 AND (percent IS NULL OR percent <= 100) AND code = upper(code)')).toEqual(['price >= 0', 'AND (percent IS NULL OR percent <= 100)', 'AND code = upper(code)']);
  });

  it('keeps the ANDs of each alternative on its line', () => {
    expect(conditions('a > 0 AND b > 0 OR c > 0 AND d > 0')).toEqual(['a > 0 AND b > 0', 'OR c > 0 AND d > 0']);
  });

  it('leaves an expression wholly in brackets, or with one condition, on one line', () => {
    expect(conditions('(starts IS NULL OR starts < ends)')).toEqual(['(starts IS NULL OR starts < ends)']);
    expect(conditions('LENGTH(code) = 2')).toEqual(['LENGTH(code) = 2']);
  });

  it('does not split inside a string, a quoted name or a CASE', () => {
    expect(conditions("note <> 'this OR that' AND \"up AND down\" > 0")).toEqual(["note <> 'this OR that'", 'AND "up AND down" > 0']);
    expect(conditions("name <> 'it''s OR not' OR name IS NULL")).toEqual(["name <> 'it''s OR not'", 'OR name IS NULL']);
    expect(conditions('CASE WHEN a AND b THEN 1 ELSE 0 END = 1 AND c')).toEqual(['CASE WHEN a AND b THEN 1 ELSE 0 END = 1', 'AND c']);
  });

  it('does not split at the AND of a BETWEEN', () => {
    expect(conditions('year BETWEEN 2020 AND 2030 AND month between 1 and 12')).toEqual(['year BETWEEN 2020 AND 2030', 'AND month between 1 and 12']);
  });

  it('does not mistake part of a name for an operator', () => {
    expect(conditions('brand = android OR sort_order > 0')).toEqual(['brand = android', 'OR sort_order > 0']);
    expect(conditions('band_or = 1 AND "or" = 2')).toEqual(['band_or = 1', 'AND "or" = 2']);
  });

  it('keeps the lines of an expression that was written on several', () => {
    expect(conditions('price >= 0\n  AND percent <= 100 OR free')).toEqual(['price >= 0', '  AND percent <= 100 OR free']);
  });
});
