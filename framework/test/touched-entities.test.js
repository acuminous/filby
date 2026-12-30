import { execFileSync } from 'node:child_process';
import path from 'node:path';
import { strictEqual as eq, deepStrictEqual as deq, throws } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';

import { getTouchedEntities } from '../index.js';
import TestFilby from './TestFilby.js';

const root = path.join(import.meta.dirname, '..');

const ADD_ENTITY = [
  '- operation: ADD_ENTITY',
  '  name: VAT Rate',
  '  fields:',
  '    type: TEXT',
  '    rate:',
  '      type: NUMERIC',
  '      json: string',
  '  key:',
  '    - type',
];

const LOCAL_MIDNIGHTS = [
  ['2024-01-15', 'Europe/London'],
  ['2024-07-15', 'Europe/London'],
  ['2024-03-31', 'Europe/London'],
  ['2024-10-27', 'Europe/London'],
  ['2024-07-15', 'Asia/Kolkata'],
  ['2024-07-15', 'Australia/Lord_Howe'],
  ['2024-01-15', 'America/New_York'],
  ['2024-03-10', 'America/Havana'],
  ['2024-11-03', 'America/Havana'],
  ['2024-03-11', 'America/Havana'],
  ['2024-11-04', 'America/Havana'],
  ['2024-09-08', 'America/Santiago'],
  ['2018-11-04', 'America/Sao_Paulo'],
  ['2011-12-30', 'Pacific/Apia'],
  ['2011-12-31', 'Pacific/Apia'],
  ['2024-07-15', 'Etc/GMT+5'],
  ['2024-07-15', 'UTC'],
];

const DATE_TIMES = [
  '2024-04-05T00:00:00Z',
  '2024-04-05t01:30:00z',
  '2024-04-05 01:30:00Z',
  '2024-04-05T01:30:00+01',
  '2024-04-05T01:30:00+0130',
  '2024-04-05T01:30:00-05:45',
  '2024-04-05T01:30:00.5Z',
  '2024-04-05T01:30:00.123+01:00',
  '2024-12-31T23:59:59-11:00',
];

describe('Touched Entities', () => {

  it('should say that the contents of a SQL migration are unknown', () => {
    deq(getTouchedEntities('001.custom.sql', 'DELETE FROM vat_rate_v1;'), { known: false });
  });

  it('should report nothing for a migration that touches no entity data or definition', () => {
    const touched = getTouchedEntities('001.schema.yaml', yaml(
      ...ADD_ENTITY,
      '- operation: ADD_PROJECTION',
      '  name: VAT Rates',
      '  root: VAT Rate@1',
    ));
    deq(touched, { known: true, operations: [] });
  });

  it('should report each entity a change set touches with its effective instant', () => {
    const touched = getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00+01:00',
      '  changes:',
      '    - entity: VAT Rate@1',
      '      action: SET',
      '      data:',
      '        - type: standard',
      '          rate: 0.20',
      '    - entity: Country',
      '      version: 2',
      '      action: DELETE',
      '      data:',
      '        - code: GB',
    ));
    deq(touched, {
      known: true,
      operations: [
        { operation: 'ADD_CHANGE_SET', description: '2024 Rates', effective: new Date('2024-04-04T23:00:00Z'), entities: [{ name: 'VAT Rate', version: 1 }, { name: 'Country', version: 2 }] },
      ],
    });
  });

  it('should report an entity once for a change set that has several frames for it', () => {
    const [{ entities }] = getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00Z',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      action: set',
      '      data:',
      '        - type: standard',
      '    - entity: VAT Rate@2',
      '      action: SET',
      '      data:',
      '        - type: standard',
      '    - entity: VAT Rate',
      '      version: 1',
      '      action: DELETE',
      '      data:',
      '        - type: reduced',
    )).operations;
    deq(entities, [{ name: 'VAT Rate', version: 1 }, { name: 'VAT Rate', version: 2 }]);
  });

  it('should report the entity of a frame whose rows are in a CSV file without reading the file', () => {
    const [{ entities }] = getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00Z',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      source: ./no-such-file.csv',
    )).operations;
    deq(entities, [{ name: 'VAT Rate', version: 1 }]);
  });

  it('should report altered and dropped entities', () => {
    const touched = getTouchedEntities('003.schema.yaml', yaml(
      '- operation: ALTER_ENTITY',
      '  name: VAT Rate',
      '  version: 1',
      '  add:',
      '    note: TEXT',
      '- operation: DROP_ENTITY',
      '  name: Country',
      '  version: 2',
    ));
    deq(touched, {
      known: true,
      operations: [
        { operation: 'ALTER_ENTITY', entities: [{ name: 'VAT Rate', version: 1 }] },
        { operation: 'DROP_ENTITY', entities: [{ name: 'Country', version: 2 }] },
      ],
    });
  });

  it('should report every operation of a migration in the order of the file', () => {
    const { operations } = getTouchedEntities('004.mixed.yml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05',
      '  timezone: Europe/London',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      source: ./rates-2024.csv',
      '- operation: ALTER_ENTITY',
      '  name: VAT Rate',
      '  version: 1',
      '  add:',
      '    note: TEXT',
      '- operation: ADD_HOOK',
      '  name: sns/add-change-set/*',
      '  event: ADD_CHANGE_SET',
      '- operation: ADD_CHANGE_SET',
      '  description: 2025 Rates',
      '  effective: 2025-01-01',
      '  timezone: Europe/London',
      '  frames:',
      '    - entity: Country@2',
      '      source: ./countries-2025.csv',
    ));
    deq(operations, [
      { operation: 'ADD_CHANGE_SET', description: '2024 Rates', effective: new Date('2024-04-04T23:00:00Z'), entities: [{ name: 'VAT Rate', version: 1 }] },
      { operation: 'ALTER_ENTITY', entities: [{ name: 'VAT Rate', version: 1 }] },
      { operation: 'ADD_CHANGE_SET', description: '2025 Rates', effective: new Date('2025-01-01T00:00:00Z'), entities: [{ name: 'Country', version: 2 }] },
    ]);
  });

  it('should read a JSON migration', () => {
    const touched = getTouchedEntities('002.rates.json', JSON.stringify([
      { operation: 'ADD_CHANGE_SET', description: '2024 Rates', effective: '2024-04-05', timezone: 'America/New_York', frames: [{ entity: 'VAT Rate@1', action: 'SET', data: [{ type: 'standard', rate: 0.2 }] }] },
      { operation: 'DROP_ENTITY', name: 'Country', version: 2 },
    ]));
    deq(touched, {
      known: true,
      operations: [
        { operation: 'ADD_CHANGE_SET', description: '2024 Rates', effective: new Date('2024-04-05T04:00:00Z'), entities: [{ name: 'VAT Rate', version: 1 }] },
        { operation: 'DROP_ENTITY', entities: [{ name: 'Country', version: 2 }] },
      ],
    });
  });

  it('should ignore the timezone of a change set whose effective date has an offset', () => {
    const [{ effective }] = getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00Z',
      '  timezone: America/New_York',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      source: ./rates-2024.csv',
    )).operations;
    deq(effective, new Date('2024-04-05T00:00:00Z'));
  });

  it('should reject a migration that Filby would not apply', () => {
    throws(() => getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      source: ./rates-2024.csv',
    )), { message: "002.rates.yaml: /0 must have required property 'effective'" });
  });

  it('should reject a calendar date that has no timezone', () => {
    throws(() => getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      source: ./rates-2024.csv',
    )), /is a calendar date in the change set's timezone, but the change set has no timezone/);
  });

  it('should say that the contents are unknown when a timezone is an offset, an abbreviation or not known', () => {
    for (const timezone of ['+01:00', 'CET', 'BST', 'Europe/Atlantis']) {
      const touched = getTouchedEntities('002.rates.yaml', yaml(
        '- operation: DROP_ENTITY',
        '  name: Country',
        '  version: 2',
        '- operation: ADD_CHANGE_SET',
        '  description: 2024 Rates',
        '  effective: 2024-04-05',
        `  timezone: '${timezone}'`,
        '  frames:',
        '    - entity: VAT Rate@1',
        '      source: ./rates-2024.csv',
      ));
      deq(touched, { known: false }, timezone);
    }
  });

  it('should not need to resolve the timezone of a change set whose effective date has an offset', () => {
    const [{ effective }] = getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00Z',
      '  timezone: CET',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      source: ./rates-2024.csv',
    )).operations;
    deq(effective, new Date('2024-04-05T00:00:00Z'));
  });

  it('should reject a frame that gives no version for its entity', () => {
    throws(() => getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00Z',
      '  frames:',
      '    - entity: VAT Rate',
      '      source: ./rates-2024.csv',
    )), { message: "002.rates.yaml: /0/frames/0 must have required property 'version'" });
  });

  it('should reject a frame that gives the version of its entity twice', () => {
    throws(() => getTouchedEntities('002.rates.yaml', yaml(
      '- operation: ADD_CHANGE_SET',
      '  description: 2024 Rates',
      '  effective: 2024-04-05T00:00:00Z',
      '  frames:',
      '    - entity: VAT Rate@1',
      '      version: 1',
      '      source: ./rates-2024.csv',
    )), { message: "Reference 'VAT Rate@1' must not also specify a version" });
  });

  it('should reject an altered or dropped entity that gives no version', () => {
    throws(() => getTouchedEntities('003.schema.yaml', yaml(
      '- operation: DROP_ENTITY',
      '  name: Country',
    )), { message: "003.schema.yaml: /0 must have required property 'version'" });
    throws(() => getTouchedEntities('003.schema.yaml', yaml(
      '- operation: ALTER_ENTITY',
      '  name: Country',
      '  add:',
      '    note: TEXT',
    )), { message: "003.schema.yaml: /0 must have required property 'version'" });
  });

  it('should report the name of an altered or dropped entity as written, because only a frame can refer to an entity as name@version', () => {
    const { operations } = getTouchedEntities('003.schema.yaml', yaml(
      '- operation: ALTER_ENTITY',
      '  name: Country@2',
      '  version: 1',
      '  add:',
      '    note: TEXT',
      '- operation: DROP_ENTITY',
      '  name: Country@2',
      '  version: 1',
    ));
    deq(operations, [
      { operation: 'ALTER_ENTITY', entities: [{ name: 'Country@2', version: 1 }] },
      { operation: 'DROP_ENTITY', entities: [{ name: 'Country@2', version: 1 }] },
    ]);
  });

  it('should reject an unsupported file type', () => {
    throws(() => getTouchedEntities('002.rates.csv', 'type,rate'), { message: 'Unsupported file type: csv' });
  });

  it('should load with require()', () => {
    const stdout = execFileSync(process.execPath, ['--eval', "const { getTouchedEntities } = require('@filby/framework'); process.stdout.write(JSON.stringify(getTouchedEntities('001.custom.sql', '')))"], { cwd: root, encoding: 'utf8' });
    eq(stdout, '{"known":false}');
  });

  describe('Effective instant', () => {

    let filby;

    before(async () => {
      filby = new TestFilby({
        nukeCustomObjects: async (tx) => {
          await tx.query('DROP TABLE IF EXISTS vat_rate_v1');
          await tx.query('DROP FUNCTION IF EXISTS get_vat_rate_v1_aggregate');
        },
      });
      await filby.reset();
    });

    beforeEach(async () => {
      await filby.wipe();
    });

    after(async () => {
      await filby.wipe();
      await filby.stop();
    });

    it('should be the instant Filby stores for a calendar date in a timezone', async () => {
      const script = yaml(...LOCAL_MIDNIGHTS.flatMap(([effective, timezone]) => addChangeSet(`${effective} ${timezone}`, effective, timezone)));
      deq(describeEffective(script), await applyAndDescribeEffective(script));
    });

    it('should be the instant Filby stores for each way of writing a date and time', async () => {
      const script = yaml(...DATE_TIMES.flatMap((effective) => addChangeSet(effective, `'${effective}'`)));
      deq(describeEffective(script), await applyAndDescribeEffective(script));
    });

    function describeEffective(script) {
      return getTouchedEntities('001.rates.yaml', script).operations.map(({ description, effective }) => `${description} = ${effective.toISOString()}`).sort();
    }

    async function applyAndDescribeEffective(script) {
      await filby.applyYaml('rates', ...ADD_ENTITY, script);
      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT description, effective FROM fby_change_set WHERE superseded_by IS NULL'));
      return rows.map(({ description, effective }) => `${description} = ${effective.toISOString()}`).sort();
    }
  });
});

function addChangeSet(description, effective, timezone) {
  return [
    '- operation: ADD_CHANGE_SET',
    `  description: ${description}`,
    `  effective: ${effective}`,
    ...(timezone === undefined ? [] : [`  timezone: ${timezone}`]),
    '  frames:',
    '    - entity: VAT Rate@1',
    '      action: SET',
    '      data:',
    `        - type: '${description}'`,
    "          rate: '0.20'",
  ];
}

function yaml(...lines) {
  return lines.join('\n');
}
