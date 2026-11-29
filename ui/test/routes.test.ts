import { describe, expect, it } from 'vitest';

import { changeSetsPath, documentsPath, entityPath, homePath, indexPath, parseVersion, projectionPath, serverIn } from '../src/routes';

describe('routes', () => {
  it('builds the index paths under the server', () => {
    expect(homePath()).toBe('/');
    expect(indexPath('production', 'projections')).toBe('/production/projections');
    expect(indexPath('production', 'entities')).toBe('/production/entities');
    expect(indexPath('staging', 'enums')).toBe('/staging/enums');
    expect(indexPath('staging', 'hooks')).toBe('/staging/hooks');
  });

  it('builds the entity path with the entity name encoded', () => {
    expect(entityPath('production', 'Park Season', 2)).toBe('/production/entities/Park%20Season/v2');
  });

  it('builds the projection paths with the projection name encoded', () => {
    expect(changeSetsPath('production', 'VAT Rates', 2)).toBe('/production/projections/VAT%20Rates/v2');
    expect(documentsPath('production', 'VAT Rates', 2, 7)).toBe('/production/projections/VAT%20Rates/v2/change-sets/7');
    expect(documentsPath('staging', 'Parks', 1, 7, new URLSearchParams([['types', 'a'], ['types', 'b']]))).toBe('/staging/projections/Parks/v1/change-sets/7?types=a&types=b');
    expect(documentsPath('staging', 'Parks', 1, 7, new URLSearchParams())).toBe('/staging/projections/Parks/v1/change-sets/7');
  });

  it('builds the path of each tab of a projection, with the timeline at the path of the projection', () => {
    expect(projectionPath('production', 'VAT Rates', 2, 'timeline')).toBe('/production/projections/VAT%20Rates/v2');
    expect(projectionPath('production', 'VAT Rates', 2, 'design')).toBe('/production/projections/VAT%20Rates/v2/design');
    expect(projectionPath('staging', 'Parks', 1, 'hooks')).toBe('/staging/projections/Parks/v1/hooks');
  });

  it('reads the server from a path', () => {
    expect(serverIn('/production/projections/Parks/v1')).toBe('production');
    expect(serverIn('/staging')).toBe('staging');
    expect(serverIn('/')).toBeUndefined();
  });

  it('parses a version segment', () => {
    expect(parseVersion('v12')).toBe(12);
    expect(parseVersion('12')).toBeUndefined();
    expect(parseVersion('vx')).toBeUndefined();
  });
});
