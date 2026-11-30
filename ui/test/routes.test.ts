import { describe, expect, it } from 'vitest';

import { changeSetsPath, documentsPath, entityDataPath, entityPath, enumPath, homePath, hookPath, indexPath, kindIn, parseVersion, projectionPath, serverIn } from '../src/routes';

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

  it('builds the path of each tab of an entity, with the timeline at the path of the entity and the key filters after it', () => {
    expect(entityPath('production', 'Park Season', 2, 'timeline')).toBe('/production/entities/Park%20Season/v2');
    expect(entityPath('production', 'Park Season', 2, 'design')).toBe('/production/entities/Park%20Season/v2/design');
    expect(entityPath('staging', 'Park', 1, 'timeline', new URLSearchParams({ code: 'DC' }))).toBe('/staging/entities/Park/v1?code=DC');
    expect(entityPath('staging', 'Park', 1, 'design', new URLSearchParams())).toBe('/staging/entities/Park/v1/design');
  });

  it("builds the path of an entity's data at a change set", () => {
    expect(entityDataPath('production', 'Park Season', 2, 7)).toBe('/production/entities/Park%20Season/v2/change-sets/7');
    expect(entityDataPath('staging', 'Park', 1, 7, new URLSearchParams([['code', 'DC'], ['fby_part', 'aggregate']]))).toBe('/staging/entities/Park/v1/change-sets/7?code=DC&fby_part=aggregate');
    expect(entityDataPath('staging', 'Park', 1, 7, new URLSearchParams())).toBe('/staging/entities/Park/v1/change-sets/7');
  });

  it('builds the enum path from the type name', () => {
    expect(enumPath('production', 'customer_type')).toBe('/production/enums/customer_type');
  });

  it('builds the hook path with the hook name encoded as one segment', () => {
    expect(hookPath('staging', 'httpbin/add-change-set/*')).toBe('/staging/hooks/httpbin%2Fadd-change-set%2F*');
    expect(hookPath('staging', 'sns/parks v1?')).toBe('/staging/hooks/sns%2Fparks%20v1%3F');
  });

  it('reads the server and the kind from the path of a hook whose name has / in it', () => {
    expect(serverIn('/staging/hooks/httpbin%2Fadd-change-set%2F*')).toBe('staging');
    expect(kindIn('/staging/hooks/httpbin%2Fadd-change-set%2F*')).toBe('hooks');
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
