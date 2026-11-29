import { describe, expect, it, vi } from 'vitest';

import { getServers } from '../src/api/config';
import { getEntity, listEntities } from '../src/api/entities';
import { getEnum, listEnums } from '../src/api/enums';
import { getHook, getHookStatus, getStatus, listHooks } from '../src/api/hooks';
import { ApiError, parseLink } from '../src/api/http';
import { getChangeLog, getChangeSets, getDocuments, getOpenApi, getProjection, listProjections } from '../src/api/projections';
import { SERVERS, changeSet, entity, enumeration, hook, hookStatus, openapi, park, projection, stubApi } from './fixtures';
import { applied, declaration } from './projectionFixtures';

describe('api', () => {
  it('lists the servers, keeping only their ids and names', async () => {
    const requests = stubApi({ '/config.json': { body: { servers: SERVERS.map((server) => ({ ...server, url: 'https://example.com' })) } } });
    expect(await getServers()).toEqual(SERVERS);
    expect(requests.map(String)).toEqual(['http://localhost/config.json']);
  });

  it('keeps where the migrations of a server live when it is told', async () => {
    const migrationsUrl = 'https://github.com/acme/refdata/blob/main/migrations';
    stubApi({ '/config.json': { body: { servers: [{ ...SERVERS[0], migrationsUrl, url: 'https://example.com' }, SERVERS[1]] } } });
    const servers = await getServers();
    expect(servers).toEqual([{ ...SERVERS[0], migrationsUrl }, SERVERS[1]]);
    expect(Object.keys(servers[1] ?? {})).toEqual(['id', 'name']);
  });

  it('lists the projections of a server from its admin handler', async () => {
    const requests = stubApi({ '/servers/staging/admin/projections': { body: [projection()] } });
    expect(await listProjections('staging')).toEqual([projection()]);
    expect(requests.map(String)).toEqual(['http://localhost/servers/staging/admin/projections']);
  });

  it('lists the entities and fetches the declaration of one', async () => {
    const requests = stubApi({ '/servers/production/admin/entities': { body: [{ name: 'Park Season', version: 2, description: null }] }, '/servers/production/admin/entities/Park%20Season/v2': { body: entity({ name: 'Park Season', version: 2 }) } });
    expect(await listEntities('production')).toEqual([{ name: 'Park Season', version: 2, description: null }]);
    expect(await getEntity('production', 'Park Season', 2)).toEqual(entity({ name: 'Park Season', version: 2 }));
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/entities', 'http://localhost/servers/production/admin/entities/Park%20Season/v2']);
  });

  it('lists the enums', async () => {
    const requests = stubApi({ '/servers/production/admin/enums': { body: [enumeration()] } });
    expect(await listEnums('production')).toEqual([enumeration()]);
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/enums']);
  });

  it('fetches the declaration of an enum by its type name', async () => {
    const declared = enumeration('customer_type', ['Guest', { value: 'Staff', since: 15 }], 'Customer Type');
    const requests = stubApi({ '/servers/production/admin/enums/customer_type': { body: declared } });
    expect(await getEnum('production', 'customer_type')).toEqual({ name: 'customer_type', declaredName: 'Customer Type', values: [{ value: 'Guest', since: null }, { value: 'Staff', since: 15 }] });
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/enums/customer_type']);
  });

  it('fetches the declaration and the delivery status of a hook, with its name encoded as one path segment', async () => {
    const declared = hook({ name: 'httpbin/add-change-set/*' });
    const requests = stubApi({ '/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*': { body: declared }, '/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*/status': { body: hookStatus(declared) } });
    expect(await getHook('production', 'httpbin/add-change-set/*')).toEqual(declared);
    expect(await getHookStatus('production', 'httpbin/add-change-set/*')).toEqual(hookStatus(declared));
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*', 'http://localhost/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*/status']);
  });

  it('lists the hooks and the delivery status of each', async () => {
    const requests = stubApi({ '/servers/production/admin/hooks': { body: [hook()] }, '/servers/production/admin/status': { body: { hooks: [hookStatus()] } } });
    expect(await listHooks('production')).toEqual([hook()]);
    expect(await getStatus('production')).toEqual([hookStatus()]);
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/hooks', 'http://localhost/servers/production/admin/status']);
  });

  it('fetches the OpenAPI document of a server', async () => {
    const requests = stubApi({ '/servers/production/api/openapi.json': { body: openapi() } });
    expect(await getOpenApi('production')).toEqual(openapi());
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/api/openapi.json']);
  });

  it('fetches the change log of a projection', async () => {
    const requests = stubApi({ '/servers/production/api/changelog': { body: [changeSet()] } });
    expect(await getChangeLog('production', 'VAT Rates', 2)).toEqual([changeSet()]);
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/api/changelog?projection=VAT+Rates&version=2']);
  });

  it('fetches the declaration of a projection and its change sets from the admin handler', async () => {
    const requests = stubApi({ '/servers/production/admin/projections/VAT%20Rates/v2': { body: declaration({ name: 'VAT Rates', version: 2 }) }, '/servers/production/admin/projections/VAT%20Rates/v2/change-sets': { body: [applied()] } });
    expect(await getProjection('production', 'VAT Rates', 2)).toEqual(declaration({ name: 'VAT Rates', version: 2 }));
    expect(await getChangeSets('production', 'VAT Rates', 2)).toEqual([applied()]);
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/projections/VAT%20Rates/v2', 'http://localhost/servers/production/admin/projections/VAT%20Rates/v2/change-sets']);
  });

  it('fetches a page of documents with its total and links', async () => {
    const headers = {
      'X-Total-Count': '5',
      Link: '</servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=1>; rel="prev", </servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=3>; rel="next"',
    };
    const requests = stubApi({ '/servers/production/api/projections/VAT%20Rates/v1': { body: [park()], headers } });
    const query = new URLSearchParams([['types', 'a'], ['types', 'b'], ['fby_page', '2']]);
    expect(await getDocuments('production', 'VAT Rates', 1, 3, query)).toEqual({
      documents: [park()],
      total: 5,
      prev: '/servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=1',
      next: '/servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=3',
    });
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/api/projections/VAT%20Rates/v1?types=a&types=b&fby_page=2&fby_change_set_id=3']);
  });

  it('falls back to the document count when there is no total', async () => {
    stubApi({ '/servers/production/api/projections/Parks/v1': { body: [park(), park({ code: 'PV' })] } });
    expect(await getDocuments('production', 'Parks', 1, 3, new URLSearchParams())).toEqual({ documents: [park(), park({ code: 'PV' })], total: 2 });
  });

  it('throws the API error message and status', async () => {
    stubApi({ '/servers/production/api/changelog': { status: 404, body: { error: "Projection 'Parks v9' does not exist" } } });
    const error = await getChangeLog('production', 'Parks', 9).catch((err) => err);
    expect(error).toBeInstanceOf(ApiError);
    expect(error.status).toBe(404);
    expect(error.message).toBe("Projection 'Parks v9' does not exist");
  });

  it('describes an error without a JSON body', async () => {
    vi.stubGlobal('fetch', async () => new Response('Bad Gateway', { status: 502, statusText: 'Bad Gateway' }));
    const error = await listProjections('production').catch((err) => err);
    expect(error.status).toBe(502);
    expect(error.message).toBe('Bad Gateway');
  });
});

describe('parseLink', () => {
  it('parses the relations', () => {
    expect(parseLink('</a?fby_page=1>; rel="prev", </a?fby_page=3>; rel="next"')).toEqual({ prev: '/a?fby_page=1', next: '/a?fby_page=3' });
  });

  it('parses a single relation', () => {
    expect(parseLink('</a?fby_page=2>; rel="next"')).toEqual({ next: '/a?fby_page=2' });
  });

  it('parses nothing', () => {
    expect(parseLink(null)).toEqual({});
  });
});
