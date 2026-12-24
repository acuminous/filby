import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { strictEqual as eq, deepEqual as deq, ok, match, throws, doesNotThrow } from 'node:assert';
import { describe, it, before, beforeEach, afterEach, after, mock } from 'node:test';
import { Validator } from '@seriousme/openapi-schema-validator';
import Ajv from 'ajv/dist/2020.js';
import addFormats from 'ajv-formats';

import { Filby } from '../index.js';
import { UNRECORDED } from '../lib/Filby.js';
import TestFilby from './TestFilby.js';

const database = { user: 'fby_test', password: 'fby_test' };
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;
const ONE_MINUTE = 60000;

describe('Instances', () => {

  let filby;
  let migrations;
  const instances = [];
  const directories = [];
  const cwd = process.cwd();

  before(async () => {
    filby = new TestFilby({});
    await filby.reset();
    await filby.stop();
    migrations = [await createDirectory({})];
    filby = new Filby({ database, migrations });
  });

  beforeEach(async () => {
    await query('DELETE FROM fby_instance');
  });

  afterEach(async () => {
    mock.timers.reset();
    process.chdir(cwd);
    await query('ALTER TABLE IF EXISTS fby_instance_hidden RENAME TO fby_instance');
    await Promise.all(instances.splice(0).map((instance) => instance.stop()));
  });

  after(async () => {
    await filby.stop();
    await Promise.all(directories.map((directory) => fs.rm(directory, { recursive: true, force: true })));
  });

  describe('Listing', () => {

    it('should list every running instance with its version', async () => {
      const before = await now();
      const first = await start({ version: '1.2.3' });
      const second = await start({ version: '1.3.0' });
      const after = await now();

      const response = await get(first);
      eq(response.status, 200);
      eq(response.headers.get('Content-Type'), 'application/json');
      const listed = await response.json();

      deq(listed.map(({ version }) => version), ['1.2.3', '1.3.0']);
      deq(await list(second), listed);
      for (const { id, started, refreshed } of listed) {
        match(id, UUID);
        eq(new Date(started).toISOString(), started);
        eq(new Date(refreshed).toISOString(), refreshed);
        ok(Date.parse(started) >= before && Date.parse(started) <= after, started);
        ok(Date.parse(refreshed) >= Date.parse(started) && Date.parse(refreshed) <= after, refreshed);
      }
      eq(new Set(listed.map(({ id }) => id)).size, 2);
    });

    it('should list instances in the order they started', async () => {
      await start({ version: 'c' });
      await start({ version: 'a' });
      await start({ version: 'b' });

      deq(await versions(), ['c', 'a', 'b']);
    });

    it('should return a version as it was given', async () => {
      await start({ version: ' Build 42 (canary) ' });

      deq(await versions(), [' Build 42 (canary) ']);
    });

    it('should list nothing when no instance has started', async () => {
      deq(await list(), []);
    });

    it('should list an instance that started without applying migrations', async () => {
      const instance = create({ version: '1.2.3' });
      await instance.init({ migrate: false });

      deq(await versions(), ['1.2.3']);
    });

    it('should list an instance once however often it is initialised', async () => {
      const instance = await start({ version: '1.2.3' });
      const [{ id, started }] = await list();

      await instance.init();
      await instance.init();

      const listed = await list();
      deq(listed.map((entry) => ({ id: entry.id, started: entry.started })), [{ id, started }]);
    });

    it('should not be cached', async () => {
      const instance = await start({ version: '1.2.3' });

      eq((await get(instance)).headers.get('Cache-Control'), 'no-cache');
    });

    it('should answer under a base path', async () => {
      await start({ version: '1.2.3' });

      const response = await filby.fetchAdmin(new Request('http://localhost/admin/instances'), { basePath: '/admin' });
      eq(response.status, 200);
      deq((await response.json()).map(({ version }) => version), ['1.2.3']);
    });
  });

  describe('Version', () => {

    it('should default to the version of the package.json in the working directory', async () => {
      process.chdir(await createDirectory({ 'package.json': JSON.stringify({ name: 'refdata', version: '4.5.6' }) }));
      await start();

      deq(await versions(), ['4.5.6']);
    });

    it('should prefer the configured version to the package.json one', async () => {
      process.chdir(await createDirectory({ 'package.json': JSON.stringify({ name: 'refdata', version: '4.5.6' }) }));
      await start({ version: '7.8.9' });

      deq(await versions(), ['7.8.9']);
    });

    it('should list an instance with no version when the working directory has no package.json', async () => {
      process.chdir(await createDirectory({}));
      await start();

      deq(await versions(), [null]);
    });

    it('should list an instance with no version when the package.json has none', async () => {
      process.chdir(await createDirectory({ 'package.json': JSON.stringify({ name: 'refdata' }) }));
      await start();

      deq(await versions(), [null]);
    });

    it('should list an instance with no version when the package.json version is not text', async () => {
      process.chdir(await createDirectory({ 'package.json': JSON.stringify({ name: 'refdata', version: 2 }) }));
      await start();

      deq(await versions(), [null]);
    });

    it('should list an instance with no version when the package.json cannot be parsed', async () => {
      process.chdir(await createDirectory({ 'package.json': '{ "version": ' }));
      await start();

      deq(await versions(), [null]);
    });

    it('should list instances with and without a version together', async () => {
      process.chdir(await createDirectory({}));
      await start();
      await start({ version: '1.2.3' });

      deq(await versions(), [null, '1.2.3']);
    });

    it('should accept a text version and reject any other', () => {
      doesNotThrow(() => new Filby({ version: '1.2.3' }));
      throws(() => new Filby({ version: 2 }), { message: 'Invalid config: /version must be string' });
      throws(() => new Filby({ version: null }), { message: 'Invalid config: /version must be string' });
    });
  });

  describe('Stopping', () => {

    it('should remove an instance as soon as it stops', async () => {
      const first = await start({ version: '1.2.3' });
      await start({ version: '1.3.0' });

      await first.stop();

      deq(await versions(), ['1.3.0']);
      eq(await countRecords(), 1);
    });

    it('should stop an instance that was never initialised', async () => {
      const instance = new Filby({ database, migrations });

      await instance.stop();

      eq(await countRecords(), 0);
    });

    it('should remove an instance that stops while it is refreshing', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      const instance = await start({ version: '1.2.3' });
      let stopped;

      await whileLocked(async (tx) => {
        mock.timers.tick(ONE_MINUTE);
        await blocked(tx);
        stopped = instance.stop();
      });
      await stopped;

      eq(await countRecords(), 0);
    });

    it('should not list an instance that only runs a command', async () => {
      const instance = create({ version: '1.2.3' });

      await instance.init({ [UNRECORDED]: true });
      eq(await countRecords(), 0);

      await instance.stop();
      eq(await countRecords(), 0);
    });
  });

  describe('Refreshing', () => {

    it('should refresh the record every minute', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      const instance = await start({ version: '1.2.3' });
      const [{ id, started }] = await list();
      await age(id, '2 minutes');
      const aged = await refreshed(id);

      mock.timers.tick(ONE_MINUTE - 1);
      eq(await refreshed(id), aged);

      mock.timers.tick(1);
      await eventually(async () => (await refreshed(id)) > aged);

      await instance.init();
      await age(id, '2 minutes');
      const agedAgain = await refreshed(id);
      mock.timers.tick(ONE_MINUTE - 1);
      eq(await refreshed(id), agedAgain);

      mock.timers.tick(1);
      await eventually(async () => (await refreshed(id)) > agedAgain);

      deq((await list()).map((entry) => entry.started), [started]);
    });

    it('should list a record that has not been refreshed for three minutes until a refresh removes it', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      await start({ version: '1.3.0' });
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");

      deq(await versions(), ['1.2.3', '1.3.0']);

      mock.timers.tick(ONE_MINUTE);
      await eventually(async () => (await countRecords()) === 1);

      deq(await versions(), ['1.3.0']);
    });

    it('should remove the record of an instance that was killed when another instance refreshes', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.4', now() - INTERVAL '1 hour', now() - INTERVAL '2 minutes')");
      await start({ version: '1.3.0' });
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.1.0', now() - INTERVAL '2 hours', now() - INTERVAL '10 minutes')");
      eq(await countRecords(), 3);

      mock.timers.tick(ONE_MINUTE);
      await eventually(async () => (await countRecords()) === 2);

      deq(await versions(), ['1.2.4', '1.3.0']);
    });

    it('should remove stale records when an instance starts', async () => {
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");

      await start({ version: '1.3.0' });

      eq(await countRecords(), 1);
      deq(await versions(), ['1.3.0']);
    });

    it('should record an instance again when its record was removed while it was still running', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      await start({ version: '1.2.3' });
      const [{ id, started }] = await list();
      await query('DELETE FROM fby_instance');

      mock.timers.tick(ONE_MINUTE);
      await eventually(async () => (await countRecords()) === 1);

      deq((await list()).map((entry) => ({ id: entry.id, version: entry.version, started: entry.started })), [{ id, version: '1.2.3', started }]);
    });

    it('should start an instance whose record cannot be written and record it at the next refresh', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      await query('ALTER TABLE fby_instance RENAME TO fby_instance_hidden');

      const instance = await start({ version: '1.2.3' });
      deq(await instance.getProjections(), []);

      await query('ALTER TABLE fby_instance_hidden RENAME TO fby_instance');
      mock.timers.tick(ONE_MINUTE);
      await eventually(async () => (await countRecords()) === 1);

      deq(await versions(), ['1.2.3']);
    });

    it('should carry on when a refresh fails and refresh again a minute later', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      await start({ version: '1.2.3' });
      const [{ id }] = await list();
      await age(id, '2 minutes');
      const aged = await refreshed(id);

      await whileLocked(async (tx) => {
        mock.timers.tick(ONE_MINUTE);
        const pid = await blocked(tx);
        await tx.query('SELECT pg_terminate_backend($1)', [pid]);
        await eventually(async () => (await tx.query('SELECT 1 FROM pg_stat_activity WHERE pid = $1', [pid])).rowCount === 0);
      });
      eq(await refreshed(id), aged);

      await eventually(async () => {
        mock.timers.tick(ONE_MINUTE);
        return (await refreshed(id)) > aged;
      });
    });

    it('should stop an instance whose record cannot be removed', async () => {
      const instance = await start({ version: '1.2.3' });
      await query('ALTER TABLE fby_instance RENAME TO fby_instance_hidden');

      await instance.stop();

      await query('ALTER TABLE fby_instance_hidden RENAME TO fby_instance');
      eq(await countRecords(), 1);
    });
  });

  describe('Reaping', () => {

    it('should report a stale record once when an instance removes it', async () => {
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");
      const [stale] = await list();
      const instance = create({ version: '1.3.0' });
      const events = collect(instance);

      await instance.init();
      await instance.init();

      deq(events.map(toJson), [{ instance: stale }]);
      ok(events[0].instance.started instanceof Date);
      ok(events[0].instance.refreshed instanceof Date);
    });

    it('should report a stale record that has no version', async () => {
      await query("INSERT INTO fby_instance (id, started, refreshed) VALUES (gen_random_uuid(), now() - INTERVAL '1 hour', now() - INTERVAL '4 minutes')");
      const instance = create({ version: '1.3.0' });
      const events = collect(instance);

      await instance.init();

      deq(events.map((event) => event.instance.version), [null]);
    });

    it('should report nothing for a record that is not stale', async () => {
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '2 minutes')");
      const instance = create({ version: '1.3.0' });
      const events = collect(instance);

      await instance.init();
      await instance.init();

      deq(events, []);
      eq(await countRecords(), 2);
    });

    it('should report nothing when an instance stops', async () => {
      const first = await start({ version: '1.2.3' });
      const second = create({ version: '1.3.0' });
      const events = collect(second);
      await second.init();

      await first.stop();
      await second.init();

      deq(events, []);
    });

    it('should report a stale record once when two instances refresh together', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      const first = create({ version: '1.3.0' });
      const second = create({ version: '1.3.0' });
      const reports = [collect(first), collect(second)];
      await first.init();
      await second.init();
      const ids = (await list()).map(({ id }) => id);
      await Promise.all(ids.map((id) => age(id, '2 minutes')));
      const aged = await Promise.all(ids.map((id) => refreshed(id)));
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");

      mock.timers.tick(ONE_MINUTE);
      await eventually(async () => (await Promise.all(ids.map((id) => refreshed(id)))).every((time, index) => time > aged[index]));
      await Promise.all([first.init(), second.init()]);

      deq(reports.flat().map((event) => event.instance.version), ['1.2.3']);
    });

    it('should keep refreshing when a listener throws', async () => {
      mock.timers.enable({ apis: ['setTimeout'] });
      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.3', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");
      const instance = create({ version: '1.3.0' });
      const reaped = [];
      instance.subscribe(Filby.STALE_INSTANCE_REAPED, (event) => {
        reaped.push(event.instance.version);
        throw new Error('Oh Noes!');
      });

      await instance.init();
      deq(reaped, ['1.2.3']);
      deq(await versions(), ['1.3.0']);

      await query("INSERT INTO fby_instance (id, version, started, refreshed) VALUES (gen_random_uuid(), '1.2.4', now() - INTERVAL '1 hour', now() - INTERVAL '3 minutes 1 second')");
      mock.timers.tick(ONE_MINUTE);
      await eventually(() => reaped.length === 2);

      deq(reaped, ['1.2.3', '1.2.4']);
      deq(await versions(), ['1.3.0']);
    });
  });

  describe('OpenAPI', () => {

    it('should describe the route in the administrative document', async () => {
      const document = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();

      const { valid, errors } = await new Validator().validate(document);
      deq(errors, undefined);
      eq(valid, true);

      const operation = document.paths['/instances'].get;
      eq(operation.operationId, 'listInstances');
      eq(operation.parameters, undefined);
      deq(Object.keys(operation.responses), ['200']);
      deq(Object.keys(operation.responses['200'].headers), ['Cache-Control']);
    });

    it('should describe the response of the route', async () => {
      process.chdir(await createDirectory({}));
      await start();
      await start({ version: '1.2.3' });

      const document = await (await filby.fetchAdmin(new Request('http://localhost/openapi.json'))).json();
      const ajv = new Ajv({ strict: false });
      addFormats(ajv);
      ajv.addSchema({ $id: 'admin', ...document });
      const validate = ajv.compile(JSON.parse(JSON.stringify(document.paths['/instances'].get.responses['200'].content['application/json'].schema).replaceAll('#/components', 'admin#/components')));

      const listed = await list();
      deq(listed.map(({ version }) => version), [null, '1.2.3']);
      eq(validate(listed), true, JSON.stringify(validate.errors));

      eq(validate([{ ...listed[1], started: 'yesterday' }]), false);
      eq(validate([{ ...listed[1], id: 'one' }]), false);
      eq(validate([{ ...listed[1], extra: true }]), false);
      eq(validate([{ ...listed[1], version: undefined }]), false);
      eq(validate([{ ...listed[1], version: 2 }]), false);
    });

    it('should leave the route out of the document that fetchProjections serves', async () => {
      const response = await filby.fetchProjections(new Request('http://localhost/openapi.json'));
      eq((await response.text()).includes('/instances'), false);
      eq((await filby.fetchProjections(new Request('http://localhost/instances'))).status, 404);
    });
  });

  function create(config) {
    const instance = new Filby({ database, migrations, ...config });
    instances.push(instance);
    return instance;
  }

  async function start(config) {
    const instance = create(config);
    await instance.init();
    return instance;
  }

  function collect(instance, event = Filby.STALE_INSTANCE_REAPED) {
    const events = [];
    instance.subscribe(event, (payload) => events.push(payload));
    return events;
  }

  function toJson(value) {
    return JSON.parse(JSON.stringify(value));
  }

  function get(instance = filby) {
    return instance.fetchAdmin(new Request('http://localhost/instances'));
  }

  async function list(instance) {
    const response = await get(instance);
    eq(response.status, 200);
    return response.json();
  }

  async function versions() {
    return (await list()).map(({ version }) => version);
  }

  async function query(text, values) {
    const { rows } = await filby.withTransaction((tx) => tx.query(text, values));
    return rows;
  }

  async function now() {
    const [{ now: time }] = await query('SELECT clock_timestamp() AS now');
    return time.getTime();
  }

  async function countRecords() {
    const [{ count }] = await query('SELECT COUNT(*)::INTEGER AS count FROM fby_instance');
    return count;
  }

  async function age(id, period) {
    await query('UPDATE fby_instance SET refreshed = now() - $2::INTERVAL WHERE id = $1', [id, period]);
  }

  async function refreshed(id) {
    const [{ refreshed: time }] = await query('SELECT refreshed FROM fby_instance WHERE id = $1', [id]);
    return time.getTime();
  }

  async function eventually(predicate) {
    const deadline = Date.now() + 5000;
    while (!(await predicate())) {
      if (Date.now() > deadline) throw new Error('Condition not met within 5000ms');
      await new Promise(setImmediate);
    }
  }

  async function whileLocked(fn) {
    await filby.withTransaction(async (tx) => {
      await tx.query('LOCK TABLE fby_instance IN ACCESS EXCLUSIVE MODE');
      await fn(tx);
    });
  }

  async function blocked(tx) {
    let pid;
    await eventually(async () => {
      const { rows } = await tx.query("SELECT l.pid FROM pg_locks l JOIN pg_database d ON d.oid = l.database WHERE d.datname = current_database() AND l.relation = 'fby_instance'::regclass AND NOT l.granted");
      pid = rows[0]?.pid;
      return pid !== undefined;
    });
    return pid;
  }

  async function createDirectory(files) {
    const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'filby-'));
    directories.push(directory);
    await Promise.all(Object.entries(files).map(([filename, content]) => fs.writeFile(path.join(directory, filename), content)));
    return directory;
  }
});
