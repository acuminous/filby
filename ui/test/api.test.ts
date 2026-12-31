import { describe, expect, it, vi } from 'vitest';

import { getServers } from '../src/api/config';
import { getAggregatePage, getEntity, getEntityPaging, getPageMax, listEntities } from '../src/api/entities';
import { getEnum, listEnums } from '../src/api/enums';
import { getHook, getStatus, listHooks } from '../src/api/hooks';
import { ApiError, parseLink } from '../src/api/http';
import { documentsRoute, documentsUrl, getChangeLog, getChangeSets, getDocuments, getProjection, listProjections } from '../src/api/projections';
import { SERVERS, changeSet, entity, enumeration, hook, hookStatus, park, polling, projection, stubApi } from './fixtures';
import { applied, declaration } from './projectionFixtures';

describe('api', () => {
  it('lists the servers, keeping only their ids, names, spaces and environments', async () => {
    const requests = stubApi({ '/config.json': { body: { servers: SERVERS.map((server) => ({ ...server, url: 'https://example.com' })) } } });
    expect(await getServers()).toEqual(SERVERS);
    expect(requests.map(String)).toEqual(['http://localhost/config.json']);
  });

  it('keeps the API address of a server when it is told it', async () => {
    const addresses = { apiUrl: 'https://filby.example.com/reference' };
    stubApi({ '/config.json': { body: { servers: [{ ...SERVERS[0], ...addresses, headers: { Authorization: 'Bearer secret' } }, SERVERS[1]] } } });
    const servers = await getServers();
    expect(servers).toEqual([{ ...SERVERS[0], ...addresses }, SERVERS[1]]);
    expect(Object.keys(servers[1] ?? {})).toEqual(['id', 'name', 'space', 'environment']);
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

  it('gives the workbook settings to an environment that takes drafts, as the settings of its Workbook, and to no other', async () => {
    const [staging, production] = SERVERS;
    const settings = { timezone: 'Europe/London', lockTimezone: false, rowLimit: 5000, keepAlive: 120000 };
    const servers = [
      { ...staging, driver: 'example-repository', drafts: true },
      { ...production, driver: 'example-repository', upstream: 'staging' },
      { id: 'offers-preview', name: 'Offers (Preview)', space: 'Offers', environment: 'Preview', driver: 'example-repository' },
      { id: 'demo-local', name: 'Demo (Local)', space: 'Demo', environment: 'Local' },
    ];
    stubApi({ '/config.json': { body: { servers, workbook: settings } } });
    expect((await getServers()).map(({ id, workbook }) => [id, workbook])).toEqual([
      [staging?.id, settings],
      [production?.id, undefined],
      ['offers-preview', undefined],
      ['demo-local', undefined],
    ]);
  });

  it('reads the largest page of entity records that a server allows from its OpenAPI document', async () => {
    const parameters = [{ name: 'fby_after', schema: { type: 'string' } }, { name: 'fby_page_size', schema: { type: 'integer', minimum: 1, default: 100, maximum: 1000 } }];
    const requests = stubApi({ '/servers/production/admin/openapi.json': { body: { openapi: '3.1.0', paths: { '/entities/{name}/v{version}/aggregate': { get: { parameters } } } } } });
    expect(await getPageMax('production')).toBe(1000);
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/openapi.json']);
  });

  it('reads the default and the largest page of entity records from the OpenAPI document of a server', async () => {
    const parameters = [{ name: 'fby_page_size', schema: { type: 'integer', minimum: 1, default: 40, maximum: 40 } }];
    stubApi({ '/servers/production/admin/openapi.json': { body: { openapi: '3.1.0', paths: { '/entities/{name}/v{version}/aggregate': { get: { parameters } } } } } });
    expect(await getEntityPaging('production')).toEqual({ pageSize: 40, pageMax: 40 });
  });

  it('finds no paging in a document that does not describe the route', async () => {
    stubApi({ '/servers/production/admin/openapi.json': { body: { openapi: '3.1.0', paths: {} } } });
    expect(await getEntityPaging('production')).toBeUndefined();
  });

  it('finds no largest page in a document that does not describe the route', async () => {
    stubApi({ '/servers/production/admin/openapi.json': { body: { openapi: '3.1.0', paths: {} } } });
    expect(await getPageMax('production')).toBeUndefined();
  });

  it('reads the first page of the records in force at a change set, with the number there are in all and the key the next page starts after', async () => {
    const route = '/servers/production/admin/entities/Park%20Season/v2/aggregate';
    const requests = stubApi({ [route]: { body: [park()], headers: { 'X-Total-Count': '2501', Link: `<${route}?fby_after=%5B%22DC%22%5D&fby_change_set_id=7&fby_page_size=1000>; rel="next"` } } });
    expect(await getAggregatePage('production', 'Park Season', 2, 7, undefined, 1000)).toEqual({ records: [park()], total: 2501, next: '["DC"]' });
    expect(requests.map(({ pathname, search }) => `${pathname}${search}`)).toEqual([`${route}?fby_change_set_id=7&fby_page_size=1000`]);
  });

  it('reads the page of records after a key, which has no count, and finds no next key on the last page', async () => {
    const route = '/servers/production/admin/entities/Park%20Season/v2/aggregate';
    const requests = stubApi({ [route]: { body: [park()], headers: { Link: `<${route}?fby_before=%5B%22GA%22%5D&fby_change_set_id=7&fby_page_size=1000>; rel="prev"` } } });
    expect(await getAggregatePage('production', 'Park Season', 2, 7, '["DC"]', 1000)).toEqual({ records: [park()], total: undefined, next: undefined });
    expect(requests.map(({ pathname, search }) => `${pathname}${search}`)).toEqual([`${route}?fby_change_set_id=7&fby_after=%5B%22DC%22%5D&fby_page_size=1000`]);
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

  it('fetches the declaration of a hook, with its name encoded as one path segment', async () => {
    const declared = hook({ name: 'httpbin/add-change-set/*' });
    const requests = stubApi({ '/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*': { body: declared } });
    expect(await getHook('production', 'httpbin/add-change-set/*')).toEqual(declared);
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/hooks/httpbin%2Fadd-change-set%2F*']);
  });

  it('lists the hooks, and reads the delivery status of each with the polling of the instance that answered and the time it was read', async () => {
    vi.useFakeTimers({ now: new Date('2026-07-01T01:00:30.000Z'), toFake: ['Date'] });
    try {
      const notifications = { counts: { pending: 0, claimed: 0, overdue: 0, exhausted: 0 }, instance: polling() };
      const requests = stubApi({ '/servers/production/admin/hooks': { body: [hook()] }, '/servers/production/admin/status': { body: { hooks: [hookStatus()], notifications } } });
      expect(await listHooks('production')).toEqual([hook()]);
      expect(await getStatus('production')).toEqual({ hooks: [hookStatus()], polling: polling(), readAt: Date.parse('2026-07-01T01:00:30.000Z') });
      expect(requests.map(String)).toEqual(['http://localhost/servers/production/admin/hooks', 'http://localhost/servers/production/admin/status']);
    } finally {
      vi.useRealTimers();
    }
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

  it('builds the URL of the documents at a change set, with its query in alphabetical order', () => {
    const query = new URLSearchParams([['types', 'b'], ['types', 'a'], ['fby_page', '2'], ['above', '0.1'], ['types', 'b']]);
    expect(documentsUrl('production', 'VAT Rates', 1, 3, query)).toBe('/servers/production/api/projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=3&fby_page=2&types=a&types=b');
    expect(documentsRoute('VAT Rates', 1, 3, query)).toBe('/projections/VAT%20Rates/v1?above=0.1&fby_change_set_id=3&fby_page=2&types=a&types=b');
    expect(documentsUrl('production', 'Parks', 1, 3, new URLSearchParams())).toBe('/servers/production/api/projections/Parks/v1?fby_change_set_id=3');
  });

  it('fetches a page of documents as Filby returns it, with its total and whether it has pages either side', async () => {
    const headers = {
      'X-Total-Count': '5',
      Link: '</servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=1>; rel="prev", </servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=3>; rel="next"',
    };
    const requests = stubApi({ '/servers/production/api/projections/VAT%20Rates/v1': { body: [park()], headers } });
    expect(await getDocuments('/servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=2')).toEqual({ body: JSON.stringify([park()]), total: 5, prev: true, next: true });
    expect(requests.map(String)).toEqual(['http://localhost/servers/production/api/projections/VAT%20Rates/v1?fby_change_set_id=3&fby_page=2']);
  });

  it('fetches a page of CSV as text', async () => {
    stubApi({ '/servers/production/api/projections/Parks/v1': { text: 'code\r\nDC\r\n', headers: { 'Content-Type': 'text/csv; charset=utf-8', 'X-Total-Count': '1' } } });
    expect(await getDocuments('/servers/production/api/projections/Parks/v1?fby_change_set_id=3&fby_format=csv')).toEqual({ body: 'code\r\nDC\r\n', total: 1, prev: false, next: false });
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
