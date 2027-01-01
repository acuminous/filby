import { strictEqual as eq } from 'node:assert';
import { describe, it, before, after } from 'node:test';

import TestFilby from './TestFilby.js';

const ADD_CHANGE_SET = `
- operation: ADD_ENTITY
  name: VAT Rate
  version: 1
  fields:
    - name: type
      type: TEXT
    - name: rate
      type: NUMERIC
      json: string
  identified_by:
    - type
- operation: ADD_CHANGE_SET
  description: 2020 VAT Rates
  effective: 2020-04-05T00:00:00.000Z
  frames:
    - entity: VAT Rate
      version: 1
      action: SET
      data:
        - type: standard
          rate: 0.10
`;

describe('TestFilby', () => {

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

  after(async () => {
    await filby.stop();
  });

  it('should number change sets from 1 after a wipe, whatever ids the database has issued', async () => {
    await filby.withTransaction((tx) => tx.query('UPDATE fby_change_set_counter SET last_id = 998'));

    await filby.wipe();
    await filby.applyYaml('add-change-set', ADD_CHANGE_SET);

    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set'));
    eq(rows.length, 1);
    eq(rows[0].id, 1);
  });

  it('should number change sets from 1 after a reset, whatever ids the database has issued', async () => {
    await filby.withTransaction((tx) => tx.query('UPDATE fby_change_set_counter SET last_id = 998'));

    await filby.reset();
    await filby.applyYaml('add-change-set', ADD_CHANGE_SET);

    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT id FROM fby_change_set'));
    eq(rows.length, 1);
    eq(rows[0].id, 1);
  });
});
