import path from 'node:path';
import { execFile } from 'node:child_process';
import { promisify } from 'node:util';
import { strictEqual as eq, ok, match, doesNotMatch } from 'node:assert';
import { describe, it } from 'node:test';
import marv from 'marv/api/promise.js';

import { renderMigration as render } from '../lib/migrations/render-migration.js';

const run = promisify(execFile);
const filby = path.resolve('bin/filby.js');
const REFUSED_TIME_ZONES = [
  "test/cli/time-zones/001.offset.yaml: /1/timezone '+01:00' is not accepted. Use 'UTC' or a region name such as 'Europe/London'",
  "test/cli/time-zones/002.abbreviation.yaml: /1/timezone 'CET' is not accepted. Use 'UTC' or a region name such as 'Europe/London'",
].join('\n');
const usage = /^Usage: filby <validate\|preview> \[--csv-row-limit <rows>\] \[--csv-byte-limit <bytes>\] \[directory \.\.\.\]$/m;

const REFUSED_QUERIES = [
  "test/cli/refused-query/001.no-query.yaml: /0 must have required property 'query'",
  "test/cli/refused-query/002.two-statements.yaml: Projection 'Park Names v1' query must be a single SELECT, so it cannot contain a semicolon",
  "test/cli/refused-query/003.not-a-select.yaml: Projection 'Park Counts v1' query must be a single SELECT, so it must begin with SELECT or WITH",
  "test/cli/refused-query/004.unbalanced-brackets.yaml: Projection 'Park Pairs v1' query must be a single SELECT, so it cannot close a bracket it did not open",
  '',
].join('\n');

describe('CLI', () => {

  describe('validate', () => {

    it('exits 0 and prints nothing when every migration is valid', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'validate', '../examples/migrations']);
      eq(stdout, '');
      eq(stderr, '');
    });

    it('exits 1 and reports every invalid migration with its file and path', async () => {
      const { code, stdout, stderr } = await fails(['validate', 'test/cli']);
      eq(code, 1);
      eq(stdout, '');
      match(stderr, /^test\/cli\/002\.broken-schema\.yaml: \/0 must have required property 'name'$/m);
      match(stderr, /^test\/cli\/003\.broken-yaml\.yaml: Flow sequence in block collection must be sufficiently indented/m);
      doesNotMatch(stderr, /001\.valid\.yaml/);
    });

    it('defaults to the migrations directory', async () => {
      const { code, stderr } = await fails(['validate'], { cwd: path.resolve('test/cli/project') });
      eq(code, 1);
      match(stderr, /^migrations\/001\.broken\.yaml: \/0\/operation must be equal to one of the allowed values/m);
    });

    it('reports a field of a type Filby refuses', async () => {
      const { code, stdout, stderr } = await fails(['validate', 'test/cli/refused-type']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, "test/cli/refused-type/001.define-opening.yaml: Entity 'opening v1' field 'opens' cannot be 'TIME WITH TIME ZONE'. Use TIME or TIMESTAMP WITH TIME ZONE\n");
    });

    it('reports a custom SQL projection without a query, and a query that is not a single SELECT', async () => {
      const { code, stdout, stderr } = await fails(['validate', 'test/cli/refused-query']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, REFUSED_QUERIES);
    });

    it('reports a SQL migration', async () => {
      const { code, stdout, stderr } = await fails(['validate', 'test/cli/sql']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, 'test/cli/sql/001.create-get-park-codes-v1-fn.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool\n');
    });

    it('reports a directory that cannot be scanned', async () => {
      const { code, stderr } = await fails(['validate', '../examples/migrations', 'test/cli/missing']);
      eq(code, 1);
      match(stderr, /^test\/cli\/missing: ENOENT/m);
    });

    it('exits 1 and reports a change set timezone that is an offset or an abbreviation', async () => {
      const { code, stdout, stderr } = await fails(['validate', 'test/cli/time-zones']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, `${REFUSED_TIME_ZONES}\n`);
    });
  });

  describe('preview', () => {

    it('prints the SQL the driver would run for every migration in order', async () => {
      const { stdout, stderr } = await run(process.execPath, [filby, 'preview', '../examples/migrations'], { maxBuffer: 16 * 1024 * 1024 });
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

    it('exits 1 and prints no SQL for a SQL migration', async () => {
      const { code, stdout, stderr } = await fails(['preview', 'test/cli/sql']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, 'test/cli/sql/001.create-get-park-codes-v1-fn.sql: Filby does not apply SQL migrations from your migrations directories. Rewrite it as a YAML or JSON migration, or run it with another tool\n');
    });

    it('exits 1 and prints no SQL when any migration is invalid', async () => {
      const { code, stdout, stderr } = await fails(['preview', 'test/cli']);
      eq(code, 1);
      eq(stdout, '');
      match(stderr, /^test\/cli\/002\.broken-schema\.yaml: \/0 must have required property 'name'$/m);
      match(stderr, /^test\/cli\/003\.broken-yaml\.yaml: /m);
    });

    it('exits 1 and prints no SQL when a change set timezone is an offset or an abbreviation', async () => {
      const { code, stdout, stderr } = await fails(['preview', 'test/cli/time-zones']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, `${REFUSED_TIME_ZONES}\n`);
    });

    it('exits 1 and prints no SQL for a custom SQL projection without a query, and a query that is not a single SELECT', async () => {
      const { code, stdout, stderr } = await fails(['preview', 'test/cli/refused-query']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, REFUSED_QUERIES);
    });

    it('exits 1 and prints no SQL for a field of a type Filby refuses', async () => {
      const { code, stdout, stderr } = await fails(['preview', 'test/cli/refused-type']);
      eq(code, 1);
      eq(stdout, '');
      eq(stderr, "test/cli/refused-type/001.define-opening.yaml: Entity 'opening v1' field 'opens' cannot be 'TIME WITH TIME ZONE'. Use TIME or TIMESTAMP WITH TIME ZONE\n");
    });
  });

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

  async function fails(args, options) {
    try {
      await run(process.execPath, [filby, ...args], options);
    } catch (err) {
      return err;
    }
    throw new Error('Expected the command to fail');
  }
});
