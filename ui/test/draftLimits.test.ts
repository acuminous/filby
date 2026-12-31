import { mkdtemp, rm, writeFile } from 'node:fs/promises';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { renderMigrationFile } from '@filby/framework';
import { createControlledDriver } from '@filby/in-memory-driver';
import { describe, expect, it, vi } from 'vitest';

import { CSV_LIMITS } from '../lib/driver-routes.js';
import { createUi } from '../lib/index.js';
import { BODY_LIMIT } from '../lib/servers.js';
import { instance } from './upstream.js';

vi.mock('@filby/framework', async (importOriginal) => {
  const framework = await importOriginal<typeof import('@filby/framework')>();
  return { ...framework, renderMigrationFile: vi.fn(framework.renderMigrationFile) };
});

const DRIVER = '@filby/in-memory-driver';
const OWN_PAGE = { 'Sec-Fetch-Site': 'same-origin', 'Content-Type': 'application/json' };
const MIGRATION = ['- operation: ADD_CHANGE_SET', '  description: "2027 prices"', '  effective: 2027-06-01', '  timezone: Europe/London', '  changes:', '    - entity: "Park@1"', '      source: "./2027-prices.park.csv"', ''].join('\n');
const DRAFT = { title: '2027 prices', comment: '', migrations: [{ migration: { name: '2027-prices.yaml', content: MIGRATION }, files: [{ name: '2027-prices.park.csv', content: 'fby_action,code,name\nSET,DC,Devon Cliffs\nSET,GA,Greenacres\n' }] }], proposed: false };

function started() {
  const { driver } = createControlledDriver({
    users: [{ userName: 'ada', name: 'Ada Okafor', password: 'ada' }],
    servers: [{ name: 'parks-staging', branch: 'main' }],
    migrations: [{ folder: 'data/migrations' }],
    access: { users: { ada: { 'parks-staging': ['READ_CHANGES', 'READ_DRAFTS', 'CREATE_DRAFT'] } } },
  } as never);
  const space = { name: 'Parks', source: { driver: DRIVER }, drafts: { migrations: 'data/migrations/' }, environments: [{ name: 'Staging', filby: instance(), branch: 'main' }] };
  return createUi({ dist: path.resolve('test/fixtures/dist'), spaces: [space], drivers: { [DRIVER]: driver }, drafting: { timezone: 'Europe/London' } } as never);
}

async function create(body: unknown) {
  const ui = started();
  const send = (route: string, headers: Record<string, string>, sent: unknown) => ui.fetch(new Request(`http://ui.test${route}`, { method: 'POST', headers, body: JSON.stringify(sent) }));
  const signedIn = await send('/drivers/filby-in-memory-driver/sign-in', OWN_PAGE, { userName: 'ada', password: 'ada' });
  const response = await send('/servers/parks-staging/create-draft', { ...OWN_PAGE, Cookie: (signedIn.headers.get('Set-Cookie') ?? '').split('; ')[0] ?? '' }, body);
  return [response.status, await response.json()];
}

type Limits = { [key: string]: number | Limits };

function lowered(limits: Limits, lowest: number): Limits[] {
  return Object.entries(limits).flatMap(([key, value]) => (typeof value === 'number' ? [{ ...limits, [key]: lowest }] : lowered(value, lowest).map((each) => ({ ...limits, [key]: each }))));
}

async function refusals(limits: Limits[]) {
  const directory = await mkdtemp(path.join(tmpdir(), 'filby-ui-limits-'));
  try {
    for (const { name, content } of DRAFT.migrations.flatMap(({ migration, files }) => [migration, ...files])) await writeFile(path.join(directory, name), content);
    return limits.map((each) => {
      try {
        renderMigrationFile(directory, '2027-prices.yaml', each as never);
        return undefined;
      } catch (err) {
        return (err as Error).message;
      }
    });
  } finally {
    await rm(directory, { recursive: true, force: true });
  }
}

describe('the limits on a CSV file of a draft', () => {
  it('are the limit on the body, which no file in a body can pass', () => {
    expect(CSV_LIMITS).toEqual({ csv: { rowLimit: BODY_LIMIT, byteLimit: BODY_LIMIT } });
  });

  it('are each a limit the framework keeps to, so a file past either one is refused', async () => {
    expect(await refusals([CSV_LIMITS, ...lowered(CSV_LIMITS, 1)])).toEqual([undefined, expect.stringMatching(/has 2 rows\. The limit is 1 /), expect.stringMatching(/is 59 bytes\. The limit is 1 /)]);
  });

  it('are the limits each migration of a draft is read with', async () => {
    vi.mocked(renderMigrationFile).mockClear();
    expect(await create(DRAFT)).toEqual([200, { ok: true, value: { id: 'draft-1', state: 'DRAFT' } }]);
    expect(vi.mocked(renderMigrationFile).mock.calls).toEqual([[expect.any(String), '2027-prices.yaml', CSV_LIMITS]]);
  });
});
