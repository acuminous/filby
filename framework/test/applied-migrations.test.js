import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strictEqual as eq, deepEqual as deq, ok } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import { Filby } from '../index.js';
import TestFilby from './TestFilby.js';

const database = { user: 'fby_test', password: 'fby_test' };
const NAMESPACES = ['default', 'alpha', 'beta'];
const FILBY_DIRECTORY = path.join(import.meta.dirname, '..', 'migrations');
const ALPHA_URL = 'https://github.com/acme/refdata/blob/main/alpha';
const BETA_URL = 'https://github.com/acme/refdata/blob/main/beta';

describe('Applied migrations', () => {

  let filby;
  const directories = [];

  before(async () => {
    filby = new TestFilby({});
    await filby.reset();
  });

  beforeEach(async () => {
    await filby.wipe();
    await forget();
  });

  after(async () => {
    await filby.wipe();
    await forget();
    await filby.stop();
    await Promise.all(directories.map((directory) => fs.rm(directory, { recursive: true, force: true })));
  });

  describe('Listing', () => {

    it('should list each applied migration with its namespace, level, file, comment and the time it was applied', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.add-park-hook.yaml': addHook('parks') });

      const before = Date.now();
      await init([{ path: alpha, url: ALPHA_URL }]);
      const after = Date.now();

      const response = await get('/migrations', [{ path: alpha, url: ALPHA_URL }]);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      const [{ applied, ...migration }, ...rest] = await listed(response);
      deq(rest, []);
      deq(migration, { namespace: 'alpha', level: 1, comment: 'add park hook', file: { name: '001.add-park-hook.yaml', url: `${ALPHA_URL}/001.add-park-hook.yaml` } });
      eq(new Date(applied).toISOString(), applied);
      ok(Date.parse(applied) >= before && Date.parse(applied) <= after, applied);
    });

    it('should list a migration that adds no change set', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.analyse.yaml': addHook('alpha-analyse') });

      await init([alpha]);

      deq(await getNames([alpha]), ['001.analyse.yaml']);
    });

    it('should list a SQL migration that an earlier version applied', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.analyse.yaml': addHook('alpha-analyse') });
      await init([alpha]);
      await fs.rename(path.join(alpha, '001.analyse.yaml'), path.join(alpha, '001.analyse.sql'));

      await init([alpha]);

      deq(await getNames([alpha]), ['001.analyse.sql']);
    });

    it("should list Filby's own migrations", async () => {
      const filenames = (await fs.readdir(FILBY_DIRECTORY)).filter((filename) => filename.endsWith('.sql')).sort().reverse();

      const migrations = (await all()).filter(({ namespace }) => namespace === 'filby');

      deq(migrations.map(({ file }) => file.name), filenames);
      deq([...new Set(migrations.map(({ file }) => file.url))], [null]);
    });

    it('should list the migrations of every configured directory', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.first.yaml': addHook('alpha-first') });
      const beta = await createDirectory({ '.marvrc': marvrc('beta'), '001.first.yaml': addHook('beta-first'), '002.second.yaml': addHook('beta-second') });
      const migrations = [{ path: alpha, url: ALPHA_URL }, { path: beta, url: BETA_URL }];

      await init(migrations);

      const files = (await listed(await get('/migrations', migrations))).map(({ namespace, level, file }) => ({ namespace, level, ...file }));
      deq(files.sort((a, b) => a.namespace.localeCompare(b.namespace) || a.level - b.level), [
        { namespace: 'alpha', level: 1, name: '001.first.yaml', url: `${ALPHA_URL}/001.first.yaml` },
        { namespace: 'beta', level: 1, name: '001.first.yaml', url: `${BETA_URL}/001.first.yaml` },
        { namespace: 'beta', level: 2, name: '002.second.yaml', url: `${BETA_URL}/002.second.yaml` },
      ]);
    });

    it('should list the migrations of directories that share the default namespace', async () => {
      const first = await createDirectory({ '002.second.yaml': addHook('default-second') });
      const second = await createDirectory({ '001.first.yaml': addHook('default-first') });
      const migrations = [{ path: first, url: ALPHA_URL }, second];

      await init(migrations);

      const files = (await listed(await get('/migrations', migrations))).map(({ namespace, level, file }) => ({ namespace, level, ...file }));
      deq(files, [
        { namespace: 'default', level: 2, name: '002.second.yaml', url: `${ALPHA_URL}/002.second.yaml` },
        { namespace: 'default', level: 1, name: '001.first.yaml', url: null },
      ]);
    });

    it('should list the migrations applied most recently first', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.first.yaml': addHook('alpha-first'), '002.second.yaml': addHook('alpha-second') });
      const beta = await createDirectory({ '.marvrc': marvrc('beta'), '001.first.yaml': addHook('beta-first') });

      await init([alpha]);
      await pause();
      await init([alpha, beta]);
      await pause();
      await fs.writeFile(path.join(alpha, '003.third.yaml'), addHook('alpha-third'));
      await init([alpha, beta]);

      const migrations = await listed(await get('/migrations', [alpha, beta]));
      deq(migrations.map(({ namespace, file }) => `${namespace} ${file.name}`), ['alpha 003.third.yaml', 'beta 001.first.yaml', 'alpha 002.second.yaml', 'alpha 001.first.yaml']);
      const times = migrations.map(({ applied }) => Date.parse(applied));
      ok(times[0] > times[1] && times[1] > times[2] && times[2] >= times[3], JSON.stringify(times));
    });

    it('should list a migration whose file the instance does not have, without a file name', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.first.yaml': addHook('alpha-first') });
      await init([alpha]);

      const migrations = (await all()).filter(({ namespace }) => namespace === 'alpha').map(({ namespace, level, comment, file }) => ({ namespace, level, comment, file }));

      deq(migrations, [{ namespace: 'alpha', level: 1, comment: 'first', file: null }]);
    });

    it('should list a migration whose level two of the directories of the instance use in its namespace, without a file name', async () => {
      const first = await createDirectory({ '.marvrc': marvrc('alpha'), '001.first.yaml': addHook('alpha-first') });
      const second = await createDirectory({ '.marvrc': marvrc('alpha'), '001.other.yaml': addHook('alpha-other') });
      await init([first]);

      const migrations = (await listed(await get('/migrations', [first, second]))).map(({ namespace, level, comment, file }) => ({ namespace, level, comment, file }));

      deq(migrations, [{ namespace: 'alpha', level: 1, comment: 'first', file: null }]);
    });

    it('should leave out a migration that is not audited', async () => {
      const alpha = await createDirectory({ '.marvrc': JSON.stringify({ namespace: 'alpha', directives: { audit: false } }), '001.first.yaml': addHook('alpha-first') });

      await init([alpha]);

      deq(await getNames([alpha]), []);
    });

    it('should respond with JSON that caches must revalidate', async () => {
      const response = await filby.fetchAdmin(new Request('http://localhost/migrations'));
      eq(response.status, 200);
      eq(response.headers.get('Cache-Control'), 'no-cache');
    });
  });

  describe('Paging', () => {

    it('should page the migrations with X-Total-Count and Link headers', async () => {
      const everything = await all();
      const total = String(everything.length);
      ok(everything.length >= 5, total);
      const base = '/migrations?fby_page_size=2';
      const link = (page) => `/migrations?fby_page=${page}&fby_page_size=2`;

      const page1 = await filby.fetchAdmin(new Request(`http://localhost${base}`));
      deq(await page1.json(), everything.slice(0, 2));
      eq(page1.headers.get('X-Total-Count'), total);
      eq(page1.headers.get('Link'), `<${link(2)}>; rel="next"`);

      const page2 = await filby.fetchAdmin(new Request(`http://localhost${base}&fby_page=2`));
      deq(await page2.json(), everything.slice(2, 4));
      eq(page2.headers.get('X-Total-Count'), total);
      eq(page2.headers.get('Link'), `<${link(1)}>; rel="prev", <${link(3)}>; rel="next"`);

      const last = Math.ceil(everything.length / 2);
      const pageN = await filby.fetchAdmin(new Request(`http://localhost${base}&fby_page=${last}`));
      deq(await pageN.json(), everything.slice((last - 1) * 2));
      eq(pageN.headers.get('Link'), `<${link(last - 1)}>; rel="prev"`);
    });

    it('should report the total and the previous page beyond the last page', async () => {
      const total = (await all()).length;

      const response = await filby.fetchAdmin(new Request(`http://localhost/migrations?fby_page_size=${total}&fby_page=3`));
      eq(response.status, 200);
      deq(await response.json(), []);
      eq(response.headers.get('X-Total-Count'), String(total));
      eq(response.headers.get('Link'), `</migrations?fby_page=2&fby_page_size=${total}>; rel="prev"`);
    });

    it('should return 100 migrations by default and 1000 at most', async () => {
      await filby.withTransaction((tx) => tx.query(`INSERT INTO migrations (level, comment, "timestamp", checksum, namespace) SELECT level, 'generated', '2001-01-01T00:00:00Z', 'x', 'alpha' FROM generate_series(1, 1001) level`));
      const total = String((await filby.withTransaction((tx) => tx.query('SELECT COUNT(*)::INTEGER AS total FROM migrations'))).rows[0].total);

      const byDefault = await filby.fetchAdmin(new Request('http://localhost/migrations'));
      eq((await byDefault.json()).length, 100);
      eq(byDefault.headers.get('X-Total-Count'), total);
      eq(byDefault.headers.get('Link'), '</migrations?fby_page=2>; rel="next"');

      const reduced = await filby.fetchAdmin(new Request('http://localhost/migrations?fby_page_size=5000'));
      eq((await reduced.json()).length, 1000);
      eq(reduced.headers.get('X-Total-Count'), total);
      eq(reduced.headers.get('Link'), '</migrations?fby_page=2&fby_page_size=5000>; rel="next"');
    });

    it('should respond with 400 for a page or page size that is not a positive integer', async () => {
      for (const parameter of ['fby_page', 'fby_page_size']) {
        for (const value of ['0', '-1', '1.5', 'two', '']) {
          const response = await filby.fetchAdmin(new Request(`http://localhost/migrations?${parameter}=${value}`));
          eq(response.status, 400, `${parameter}=${value}`);
          deq(await response.json(), { error: `Query parameter '${parameter}' must be a positive integer` }, `${parameter}=${value}`);
        }
      }
    });

    it('should respond with 400 for a page or page size that is repeated', async () => {
      for (const query of ['fby_page=1&fby_page=1', 'fby_page_size=1&fby_page_size=2']) {
        const response = await filby.fetchAdmin(new Request(`http://localhost/migrations?${query}`));
        eq(response.status, 400, query);
        deq(await response.json(), { error: `Query parameter '${query.split('=')[0]}' must not be repeated` }, query);
      }
    });

    it('should include the base path in the Link header', async () => {
      const response = await filby.fetchAdmin(new Request('http://localhost/admin/migrations?fby_page_size=1'), { basePath: '/admin' });
      eq(response.headers.get('Link'), '</admin/migrations?fby_page=2&fby_page_size=1>; rel="next"');
    });
  });

  describe('OpenAPI', () => {

    it('should describe the route in the administrative document', async () => {
      const document = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();

      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);

      const operation = document.paths['/migrations'].get;
      eq(operation.operationId, 'listAppliedMigrations');
      deq(operation.parameters.map(({ name, required }) => ({ name, required })), [{ name: 'fby_page', required: undefined }, { name: 'fby_page_size', required: undefined }]);
      deq(operation.parameters.find(({ name }) => name === 'fby_page_size').schema, { type: 'integer', minimum: 1, default: 100, maximum: 1000 });
      deq(Object.keys(operation.responses), ['200', '400']);
      deq(Object.keys(operation.responses['200'].headers), ['Cache-Control', 'X-Total-Count', 'Link']);
    });

    it('should describe the response of the route', async () => {
      const alpha = await createDirectory({ '.marvrc': marvrc('alpha'), '001.first.yaml': addHook('alpha-first') });
      await init([{ path: alpha, url: ALPHA_URL }]);

      const document = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();
      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      ajv.addSchema({ $id: 'admin', ...document });
      const validate = ajv.compile(JSON.parse(JSON.stringify(document.paths['/migrations'].get.responses['200'].content['application/json'].schema).replaceAll('#/components', 'admin#/components')));

      const known = await listed(await get('/migrations', [{ path: alpha, url: ALPHA_URL }]));
      eq(known[0].file.url, `${ALPHA_URL}/001.first.yaml`);
      eq(validate(known), true, JSON.stringify(validate.errors));

      const unknown = await all();
      eq(unknown.some(({ file }) => file === null), true);
      eq(unknown.some(({ file }) => file?.url === null), true);
      eq(validate(unknown), true, JSON.stringify(validate.errors));

      eq(validate([{ ...known[0], applied: 'yesterday' }]), false);
      eq(validate([{ ...known[0], extra: true }]), false);
      eq(validate([{ ...known[0], level: undefined }]), false);
    });

    it('should leave the route out of the document that fetchProjections serves', async () => {
      const response = await filby.fetchProjections(new Request('http://localhost/openapi.json'));
      eq((await response.text()).includes('/migrations'), false);
      eq((await filby.fetchProjections(new Request('http://localhost/migrations'))).status, 404);
    });
  });

  async function all() {
    const response = await filby.fetchAdmin(new Request('http://localhost/migrations?fby_page_size=1000'));
    eq(response.status, 200);
    return response.json();
  }

  async function listed(response) {
    return (await response.json()).filter(({ namespace }) => namespace !== 'filby');
  }

  async function getNames(migrations) {
    return (await listed(await get('/migrations', migrations))).map(({ file }) => file.name);
  }

  async function get(route, migrations) {
    return withFilby(migrations, async (instance) => {
      await instance.init({ migrate: false });
      return instance.fetchAdmin(new Request(`http://localhost${route}`));
    });
  }

  async function init(migrations) {
    return withFilby(migrations, (instance) => instance.init());
  }

  async function withFilby(migrations, fn) {
    const instance = new Filby({ database, migrations });
    try {
      return await fn(instance);
    } finally {
      await instance.stop();
    }
  }

  async function forget() {
    await filby.withTransaction((tx) => tx.query('DELETE FROM migrations WHERE namespace = ANY($1)', [NAMESPACES]));
  }

  async function createDirectory(files) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'filby-'));
    directories.push(directory);
    await Promise.all(Object.entries(files).map(([filename, content]) => fs.writeFile(path.join(directory, filename), content)));
    return directory;
  }
});

function pause() {
  return new Promise((resolve) => {
    setTimeout(resolve, 5);
  });
}

function marvrc(namespace) {
  return JSON.stringify({ namespace });
}

function addHook(name) {
  return ['- operation: ADD_HOOK', `  name: ${name}`, '  event: ADD_CHANGE_SET'].join('\n');
}
