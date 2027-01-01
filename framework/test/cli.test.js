import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { strictEqual as eq, deepStrictEqual as deq, ok, match, doesNotMatch } from 'node:assert';
import { describe, it, before, after } from 'node:test';
import marv from 'marv/api/promise.js';

import { renderMigration as render } from '../lib/migrations/render-migration.js';

const run = promisify(execFile);
const filby = path.resolve('bin/filby.js');
const REFUSED_TIME_ZONES = [
  "test/cli/time-zones/001.offset.yaml: /1/timezone '+01:00' is not accepted. Use 'UTC' or a region name such as 'Europe/London'",
  "test/cli/time-zones/002.abbreviation.yaml: /1/timezone 'CET' is not accepted. Use 'UTC' or a region name such as 'Europe/London'",
].join('\n');
const usage = /^Usage: filby <validate\|preview> \[--config <file>\]\n {7}filby migrate --config <file>\n {7}filby export --config <file> --projection <name@version> --out <file>$/m;

const REFUSED_QUERIES = [
  "test/cli/refused-query/001.no-query.yaml: /0 must have required property 'query'",
  "test/cli/refused-query/002.two-statements.yaml: Projection 'Park Names v1' query must be a single SELECT, so it cannot contain a semicolon",
  "test/cli/refused-query/003.not-a-select.yaml: Projection 'Park Counts v1' query must be a single SELECT, so it must begin with SELECT or WITH",
  "test/cli/refused-query/004.unbalanced-brackets.yaml: Projection 'Park Pairs v1' query must be a single SELECT, so it cannot close a bracket it did not open",
  '',
].join('\n');

const REFUSED_REFERENCES = [
  "test/cli/refused-references/002.field-to-compound-key.yaml: Entity 'Rate v1' field 'Park Code' cannot reference entity 'Season v1' because its key has more than one field ('Park Code', 'Type', 'Start'). Declare the reference with 'on', naming each field of the key",
  "test/cli/refused-references/003.on-misses-key-field.yaml: Entity 'Rate v2' reference to entity 'Season v1' does not map a field to 'Start', which is a field of its key",
  "test/cli/refused-references/004.different-types.yaml: Entity 'Rate v3' field 'Park Code' is INTEGER, but it references field 'Code' of entity 'Park v1', which is TEXT",
  "test/cli/refused-references/005.missing-field.yaml: Entity 'Pitch v1' reference to entity 'Old Park v1' names field 'Old Park Code', which the entity does not have",
  "test/cli/refused-references/006.declared-later.yaml: Entity 'Rate v4' references a non existent entity 'Region v1'; it is declared later, in test/cli/refused-references/010.region.yaml",
  "test/cli/refused-references/007.drop-referred.yaml: Entity 'Park v1' cannot be dropped because entity 'Pitch v1' refers to it",
  "test/cli/refused-references/009.reference-dropped.yaml: Entity 'Pitch v1' references a non existent entity 'Old Park v1'; test/cli/refused-references/008.drop-old-park.yaml dropped it",
  "test/cli/refused-references/011.drop-missing-reference.yaml: Entity 'Pitch v1' has no reference to entity 'Region v1' on 'Park Code'",
  "test/cli/refused-references/012.misspelt.yaml: Entity 'Rate v5' references a non existent entity 'Prak v1'; none of the migrations given declares it",
  '',
].join('\n');

describe('CLI', () => {

  let directory;
  let files = 0;

  before(() => {
    directory = fs.mkdtempSync(path.join(os.tmpdir(), 'filby-cli-'));
  });

  after(() => {
    fs.rmSync(directory, { recursive: true, force: true });
  });

  describe('validate', () => {

    it('exits 0 and prints nothing when every migration is valid', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'validate', ...configured('../examples/migrations')]);
      eq(stdout, '');
      eq(stderr, '');
    });

    it('exits 1 and reports every invalid migration with its file and path', async () => {
      const { code, stdout, stderr } = await fails(['validate', ...configured('test/cli')]);
      eq(code, 1);
      eq(stdout, '');
      match(stderr, /^test\/cli\/002\.broken-schema\.yaml: \/0 must have required property 'name'$/m);
      match(stderr, /^test\/cli\/003\.broken-yaml\.yaml: Flow sequence in block collection must be sufficiently indented/m);
      doesNotMatch(stderr, /001\.valid\.yaml/);
    });

    it('reads the migrations directory of the working directory when the configuration lists none', async () => {
      const { code, stderr } = await fails(['validate', '--config', writeConfig({})], { cwd: path.resolve('test/cli/project') });
      eq(code, 1);
      match(stderr, /^migrations\/001\.broken\.yaml: \/0\/operation must be equal to one of the allowed values/m);
    });

    it('reads a relative directory from the working directory and not from the configuration file', async () => {
      const { code, stderr } = await fails(['validate', ...configured('migrations')], { cwd: path.resolve('test/cli/project') });
      eq(code, 1);
      match(stderr, /^migrations\/001\.broken\.yaml: /m);
    });

    it('reads a directory configured with the address its files can be read at', async () => {
      const { stderr } = await run(process.execPath, [filby, 'validate', '--config', writeConfig({ migrations: [{ path: 'test/cli/references', url: 'https://github.com/acme/refdata/blob/main/migrations' }] })]);
      eq(stderr, '');
    });

    it('reads a directory the configuration lists twice once', async () => {
      const { stderr } = await run(process.execPath, [filby, 'validate', ...configured('test/cli/references', 'test/cli/references')]);
      eq(stderr, '');
    });

    it('opens no database, so it accepts a configuration whose database cannot be reached', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'validate', '--config', writeConfig({ database: { host: '127.0.0.1', port: 1, user: 'nobody', password: 'wrong' }, migrations: ['test/cli/references'] })]);
      eq(stdout, '');
      eq(stderr, '');
    });

    it('reports a field of a type Filby refuses', async () => {
      const { code, stdout, stderr } = await fails(['validate', ...configured('test/cli/refused-type')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, "test/cli/refused-type/001.define-opening.yaml: Entity 'opening v1' field 'opens' cannot be 'TIME WITH TIME ZONE'. Use TIME or TIMESTAMP WITH TIME ZONE\n");
    });

    it('reports a custom SQL projection without a query, and a query that is not a single SELECT', async () => {
      const { code, stdout, stderr } = await fails(['validate', ...configured('test/cli/refused-query')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, REFUSED_QUERIES);
    });

    it('accepts references to entities declared in earlier files', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'validate', ...configured('test/cli/references')]);
      eq(stdout, '');
      eq(stderr, '');
    });

    it('reports the references it can tell are wrong from the files it has been shown', async () => {
      const { code, stdout, stderr } = await fails(['validate', ...configured('test/cli/refused-references')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, REFUSED_REFERENCES);
    });

    it('reads directories that share a namespace in level order, as they are applied', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'validate', ...configured('test/cli/references-by-level/first', 'test/cli/references-by-level/second')]);
      eq(stdout, '');
      eq(stderr, '');
    });

    it('refuses a reference to an entity declared at an earlier level of a directory the configuration does not list', async () => {
      const { code, stderr } = await fails(['validate', ...configured('test/cli/references-by-level/first')]);
      eq(code, 1);
      eq(stderr, "test/cli/references-by-level/first/002.pitch.yaml: Entity 'Pitch v1' references a non existent entity 'Park v1'; none of the migrations given declares it\n");
    });

    it('reads one namespace after another, as they are applied', async () => {
      const { code, stderr } = await fails(['validate', ...configured('test/cli/references-by-namespace/alpha', 'test/cli/references-by-namespace/beta')]);
      eq(code, 1);
      eq(stderr, "test/cli/references-by-namespace/alpha/002.pitch.yaml: Entity 'Pitch v1' references a non existent entity 'Park v1'; it is declared later, in test/cli/references-by-namespace/beta/001.park.yaml\n");

      const { stderr: reversed } = await run(process.execPath, [filby, 'validate', ...configured('test/cli/references-by-namespace/beta', 'test/cli/references-by-namespace/alpha')]);
      eq(reversed, '');
    });

    it('refuses a reference to an entity declared in a directory the configuration does not list', async () => {
      const { code, stderr } = await fails(['validate', ...configured('test/cli/references-by-namespace/alpha')]);
      eq(code, 1);
      eq(stderr, "test/cli/references-by-namespace/alpha/002.pitch.yaml: Entity 'Pitch v1' references a non existent entity 'Park v1'; none of the migrations given declares it\n");
    });

    it('reports a SQL migration', async () => {
      const { code, stdout, stderr } = await fails(['validate', ...configured('test/cli/sql')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, 'test/cli/sql/001.create-get-park-codes-v1-fn.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool\n');
    });

    it('reports a directory that cannot be scanned', async () => {
      const { code, stderr } = await fails(['validate', ...configured('../examples/migrations', 'test/cli/missing')]);
      eq(code, 1);
      match(stderr, /^test\/cli\/missing: ENOENT/m);
    });

    it('exits 1 and reports a change set timezone that is an offset or an abbreviation', async () => {
      const { code, stdout, stderr } = await fails(['validate', ...configured('test/cli/time-zones')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, `${REFUSED_TIME_ZONES}\n`);
    });
  });

  describe('preview', () => {

    it('prints the SQL the driver would run for every migration in order', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'preview', ...configured('../examples/migrations')], { maxBuffer: 16 * 1024 * 1024 });
      eq(stderr, '');
      const directory = path.resolve('../examples/migrations');
      const scanned = await marv.scan(directory, { filter: /\.(ya?ml|json|sql)$/ });
      const expected = scanned
        .sort((a, b) => a.level - b.level)
        .map((migration) => `-- ../examples/migrations/${migration.filename}\n${render({ ...migration, directory })}\n`)
        .join('');
      eq(stdout, expected);
      ok(stdout.startsWith('-- ../examples/migrations/0000.define-schema.yaml'));
    });

    it('prints the SQL in the order of the directories the configuration lists', async () => {
      const { stdout } = await run(process.execPath, [filby, 'preview', ...configured('test/cli/references-by-level/first', 'test/cli/references-by-level/second')]);
      ok(stdout.indexOf('-- test/cli/references-by-level/first/002.pitch.yaml') < stdout.indexOf('-- test/cli/references-by-level/second/001.park.yaml'));
    });

    it('exits 1 and prints no SQL for the references it can tell are wrong from the files it has been shown', async () => {
      const { code, stdout, stderr } = await fails(['preview', ...configured('test/cli/refused-references')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, REFUSED_REFERENCES);
    });

    it('exits 1 and prints no SQL for a SQL migration', async () => {
      const { code, stdout, stderr } = await fails(['preview', ...configured('test/cli/sql')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, 'test/cli/sql/001.create-get-park-codes-v1-fn.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool\n');
    });

    it('exits 1 and prints no SQL when any migration is invalid', async () => {
      const { code, stdout, stderr } = await fails(['preview', ...configured('test/cli')]);
      eq(code, 1);
      eq(stdout, '');
      match(stderr, /^test\/cli\/002\.broken-schema\.yaml: \/0 must have required property 'name'$/m);
      match(stderr, /^test\/cli\/003\.broken-yaml\.yaml: /m);
    });

    it('exits 1 and prints no SQL when a change set timezone is an offset or an abbreviation', async () => {
      const { code, stdout, stderr } = await fails(['preview', ...configured('test/cli/time-zones')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, `${REFUSED_TIME_ZONES}\n`);
    });

    it('exits 1 and prints no SQL for a custom SQL projection without a query, and a query that is not a single SELECT', async () => {
      const { code, stdout, stderr } = await fails(['preview', ...configured('test/cli/refused-query')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, REFUSED_QUERIES);
    });

    it('exits 1 and prints no SQL for a field of a type Filby refuses', async () => {
      const { code, stdout, stderr } = await fails(['preview', ...configured('test/cli/refused-type')]);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, "test/cli/refused-type/001.define-opening.yaml: Entity 'opening v1' field 'opens' cannot be 'TIME WITH TIME ZONE'. Use TIME or TIMESTAMP WITH TIME ZONE\n");
    });
  });

  for (const command of ['validate', 'preview']) {

    describe(`${command} usage`, () => {

      it('refuses a directory as it refuses any argument it does not take', async () => {
        const { code, stdout, stderr } = await fails([command, 'migrations']);
        eq(code, 1);
        eq(stdout, '');
        match(stderr, /^Unexpected argument 'migrations'\. This command does not take positional arguments\nUsage: filby/);
      });

      it('refuses a directory given with a configuration', async () => {
        const { code, stderr } = await fails([command, ...configured('test/cli/references'), 'test/cli/references']);
        eq(code, 1);
        match(stderr, /^Unexpected argument 'test\/cli\/references'\. /);
      });

      it('refuses an option it does not know', async () => {
        const { code, stdout, stderr } = await fails([command, '--nope']);
        eq(code, 1);
        eq(stdout, '');
        match(stderr, /^Unknown option '--nope'\nUsage: filby/);
      });

      it('refuses --csv-row-limit and says to set csv.rowLimit in the configuration', async () => {
        for (const args of [['--csv-row-limit', '2', 'migrations'], ['--csv-row-limit=2'], ['--csv-row-limit']]) {
          const { code, stdout, stderr } = await fails([command, ...args]);
          eq(code, 1);
          eq(stdout, '');
          match(stderr, /^Option '--csv-row-limit' is not accepted\. Set 'csv\.rowLimit' in a configuration file and pass it with --config <file>\nUsage: filby/);
        }
      });

      it('refuses --csv-byte-limit and says to set csv.byteLimit in the configuration', async () => {
        for (const args of [['--csv-byte-limit', '66', 'migrations'], ['--csv-byte-limit=66'], ['--csv-byte-limit']]) {
          const { code, stdout, stderr } = await fails([command, ...args]);
          eq(code, 1);
          eq(stdout, '');
          match(stderr, /^Option '--csv-byte-limit' is not accepted\. Set 'csv\.byteLimit' in a configuration file and pass it with --config <file>\nUsage: filby/);
        }
      });

      it('reads the migrations directory of the working directory without --config, as with an empty configuration', async () => {
        for (const cwd of ['test/cli/project', 'test/cli/defaults', 'test/cli/references'].map((relative) => path.resolve(relative))) {
          const bare = await outcome([command], { cwd });
          const empty = await outcome([command, '--config', writeConfig({})], { cwd });
          deq(bare, empty);
        }
      });

      it('refuses what the migrations directory of the working directory gets wrong without --config', async () => {
        const { code, stdout, stderr } = await outcome([command], { cwd: path.resolve('test/cli/project') });
        eq(code, 1);
        eq(stdout, '');
        match(stderr, /^migrations\/001\.broken\.yaml: \/0\/operation must be equal to one of the allowed values/m);
      });

      it('accepts a valid migrations directory of the working directory without --config', async () => {
        const { code, stdout, stderr } = await outcome([command], { cwd: path.resolve('test/cli/defaults') });
        eq(code, 0);
        eq(stderr, '');
        eq(stdout.startsWith('-- migrations/001.park.yaml\n'), command === 'preview');
      });

      it('reports a missing migrations directory of the working directory without --config', async () => {
        const { code, stderr } = await outcome([command], { cwd: path.resolve('test/cli/references') });
        eq(code, 1);
        match(stderr, /^migrations: ENOENT/);
      });

      it('rejects an unreadable config', async () => {
        const { code, stderr } = await fails([command, '--config', path.join(directory, 'missing.json')]);
        eq(code, 1);
        match(stderr, /^Cannot read config '.*missing\.json': ENOENT/m);
      });

      it('rejects a configuration that filby migrate would reject', async () => {
        const { code, stdout, stderr } = await fails([command, '--config', writeConfig({ migrations: ['test/cli/references'], csv: { rowLimit: 0 }, wombat: true })]);
        eq(code, 1);
        eq(stdout, '');
        eq(stderr, "Invalid config: / must NOT have additional property 'wombat'\nInvalid config: /csv/rowLimit must be >= 1\n");
      });
    });
  }

  it('prints usage for an unknown command', async () => {
    const { code, stderr } = await fails(['wombat']);
    eq(code, 1);
    match(stderr, usage);
  });

  it('prints usage when no command is given', async () => {
    const { code, stderr } = await fails([]);
    eq(code, 1);
    match(stderr, usage);
  });

  function configured(...migrations) {
    return ['--config', writeConfig({ migrations })];
  }

  function writeConfig(config) {
    const file = path.join(directory, `filby-${files++}.json`);
    fs.writeFileSync(file, JSON.stringify(config));
    return file;
  }

  async function outcome(args, options) {
    const { code = 0, stdout, stderr } = await run(process.execPath, [filby, ...args], options).catch((err) => err);
    return { code, stdout, stderr };
  }

  async function fails(args, options) {
    try {
      await run(process.execPath, [filby, ...args], options);
    } catch (err) {
      return err;
    }
    throw new Error('Expected the command to fail');
  }
});
