import { ok, strictEqual as eq, deepEqual as deq, rejects, match } from 'node:assert';
import { describe, it, before, beforeEach, after } from 'node:test';
import { PostgresError } from 'pg-error-enum';

import TestFilby from './TestFilby.js';

const { UNIQUE_VIOLATION, NOT_NULL_VIOLATION, FOREIGN_KEY_VIOLATION } = PostgresError;

const config = {
  database: {
    user: 'fby_test',
    password: 'fby_test',
  },
  notifications: {
    initialDelay: '0ms',
    interval: '100ms',
    maxAttempts: 3,
    maxRescheduleDelay: '100ms',
  },
};

describe('Database Schema', () => {

  let filby;

  before(async () => {
    filby = new TestFilby(config);
    await filby.reset();
  });

  beforeEach(async () => {
    await filby.wipe();
  });

  after(async () => {
    await filby.stop();
  });

  async function getDatabaseTime() {
    const { rows } = await filby.withTransaction((tx) => tx.query('SELECT now()'));
    return rows[0].now;
  }

  describe('Projections', () => {
    it('should prevent duplicate projections', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (name, version, function_name) VALUES
          ('NOT DUPLICATE', 1, 'get_not_duplicate_v1'),
          ('NOT DUPLICATE', 2, 'get_not_duplicate_v2'),
          ('NOT DUPLICATE A', 1, 'get_not_duplicate_a_v1'),
          ('NOT DUPLICATE B', 1, 'get_not_duplicate_b_v1')
        `);
      });

      await rejects(async () => {
        await filby.withTransaction(async (tx) => {
          await tx.query(`INSERT INTO fby_projection (name, version, function_name) VALUES
            ('DUPLICATE', 1, 'get_duplicate_v1'),
            ('DUPLICATE', 1, 'get_duplicate_v1')
          `);
        });
      }, (err) => {
        eq(err.code, UNIQUE_VIOLATION);
        return true;
      });
    });

    it('should enforce projections are named', async () => {
      await rejects(async () => {
        await filby.withTransaction(async (tx) => {
          await tx.query("INSERT INTO fby_projection (name, version, function_name) VALUES (NULL, 1, 'get_ok_v1')");
        });
      }, (err) => {
        eq(err.code, NOT_NULL_VIOLATION);
        return true;
      });
    });

    it('should enforce projections are versioned', async () => {
      await rejects(async () => {
        await filby.withTransaction(async (tx) => {
          await tx.query("INSERT INTO fby_projection (name, version, function_name) VALUES ('OK', NULL, 'get_ok_v1')");
        });
      }, (err) => {
        eq(err.code, NOT_NULL_VIOLATION);
        return true;
      });
    });

    it('should dereference dependencies when deleted', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_projection (id, name, version, function_name) VALUES (1, 'Parks', 1, 'get_parks_v1')");
        await tx.query("INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES (1, 'Park', 1, 'park_v1', 'get_park_v1_aggregate')");
        await tx.query('INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES (1, 1)');
        await tx.query('DELETE FROM fby_projection');
      });

      const { rows: dependencies } = await filby.withTransaction((tx) => tx.query('SELECT * from fby_projection_entity'));
      eq(dependencies.length, 0);
    });
  });

  describe('Entities', () => {

    it('should prevent deletion when there are dependent projections', async () => {
      await rejects(() => filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_projection (id, name, version, function_name) VALUES (1, 'Parks', 1, 'get_parks_v1')");
        await tx.query("INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES (1, 'Park', 1, 'park_v1', 'get_park_v1_aggregate')");
        await tx.query('INSERT INTO fby_projection_entity (projection_id, entity_id) VALUES (1, 1)');
        await tx.query('DELETE FROM fby_entity');
      }), (err) => {
        eq(err.code, FOREIGN_KEY_VIOLATION);
        return true;
      });
    });

    it('should NOT cascade deletes to data frames', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES (1, 'Park', 1, 'park_v1', 'get_park_v1_aggregate')");
        await tx.query("INSERT INTO fby_change_set (id, description, effective) VALUES (1, 'Park updates',now())");
        await tx.query("INSERT INTO fby_data_frame (id, change_set_id, entity_id, action) VALUES (1, 1, 1, 'SET')");
      });

      await rejects(() => filby.withTransaction((tx) => tx.query('DELETE FROM fby_entity')), (err) => {
        eq(err.code, FOREIGN_KEY_VIOLATION);
        return true;
      });
    });

    it('should NOT cascade deletes to change set entities', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES (1, 'Park', 1, 'park_v1', 'get_park_v1_aggregate')");
        await tx.query("INSERT INTO fby_change_set (id, description, effective) VALUES (1, 'Park updates',now())");
        await tx.query('INSERT INTO fby_change_set_entity (change_set_id, entity_id) VALUES (1, 1)');
      });

      await rejects(() => filby.withTransaction((tx) => tx.query('DELETE FROM fby_entity')), (err) => {
        eq(err.code, FOREIGN_KEY_VIOLATION);
        return true;
      });
    });
  });

  describe('Hooks', () => {
    it('should prevent duplicate projection hooks', async () => {

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_projection (id, name, version, function_name) VALUES
          (1, 'Park', 1, 'get_park_v1'),
          (2, 'Park', 2, 'get_park_v2')
        `);

        await tx.query(`INSERT INTO fby_hook (name, event, projection_id) VALUES
          ('change 1', 'ADD_CHANGE_SET', 1),
          ('change 2', 'ADD_CHANGE_SET', 2),
          ('change 3', 'ADD_CHANGE_SET', NULL)
        `);
      });

      await rejects(async () => {
        await filby.withTransaction(async (tx) => {
          await tx.query("INSERT INTO fby_hook (name, event, projection_id) VALUES ('change 1', 'ADD_CHANGE_SET', 1)");
        });
      }, (err) => {
        eq(err.code, UNIQUE_VIOLATION);
        return true;
      });
    });

    it('should cascade deletes from projection', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_projection (id, name, version, function_name) VALUES (1, 'Park', 1, 'get_park_v1')");
        await tx.query("INSERT INTO fby_hook (name, event, projection_id) VALUES ('change', 'ADD_CHANGE_SET', 1)");
        await tx.query('DELETE FROM fby_projection');
      });

      const { rows: hooks } = await filby.withTransaction((tx) => tx.query('SELECT * from fby_hook'));
      eq(hooks.length, 0);
    });
  });

  describe('Notifications', () => {
    it('should cascade deletes from projection via hook', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_projection (id, name, version, function_name) VALUES (1, 'Park', 1, 'get_park_v1')");
        await tx.query("INSERT INTO fby_hook (id, name, event, projection_id) VALUES (1, 'change', 'ADD_CHANGE_SET', 1)");
        await tx.query("INSERT INTO fby_notification (id, hook_id, projection_name, projection_version) VALUES (1, 1, 'Park', 1)");
        await tx.query('DELETE FROM fby_projection');
      });

      const { rows: notifications } = await filby.withTransaction((tx) => tx.query('SELECT * from fby_notification'));
      eq(notifications.length, 0);
    });

    it('should cascade deletes from hook', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_projection (id, name, version, function_name) VALUES (1, 'Park', 1, 'get_park_v1')");
        await tx.query("INSERT INTO fby_hook (id, name, event, projection_id) VALUES (1, 'change', 'ADD_CHANGE_SET', 1)");
        await tx.query("INSERT INTO fby_notification (id, hook_id, projection_name, projection_version) VALUES (1, 1, 'Park', 1)");
        await tx.query('DELETE FROM fby_hook');
      });

      const { rows: notifications } = await filby.withTransaction((tx) => tx.query('SELECT * from fby_notification'));
      eq(notifications.length, 0);
    });
  });

  describe('Change Sets', () => {
    it('should prevent duplicate change sets', async () => {

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_change_set (id, description, effective) VALUES
          (1, 'Park updates', '2023-01-01T00:00:00.000Z'),
          (2, 'Park updates', '2023-01-01T00:00:00.000Z')
        `);
      });

      await rejects(async () => {
        await filby.withTransaction(async (tx) => {
          await tx.query(`INSERT INTO fby_change_set (id, description, effective) VALUES
            (3, 'Park updates', '2023-01-01T00:00:00.000Z'),
            (3, 'Park updates', '2023-01-01T00:00:00.000Z')`);
        });
      }, (err) => {
        eq(err.code, UNIQUE_VIOLATION);
        return true;
      });
    });

    it('should enforce change sets have effective dates', async () => {
      await rejects(async () => {
        await filby.withTransaction(async (tx) => {
          await tx.query("INSERT INTO fby_change_set (id, description, effective) VALUES (1, 'Park updates', NULL)");
        });
      }, (err) => {
        eq(err.code, NOT_NULL_VIOLATION);
        return true;
      });
    });

    it('should reference superseding and reissued change sets', async () => {
      const { rows: constraints } = await filby.withTransaction((tx) => tx.query(`
        SELECT a.attname AS column, c.confrelid::regclass::TEXT AS referenced_table, fa.attname AS referenced_column
        FROM pg_constraint c
        INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = c.conkey[1]
        INNER JOIN pg_attribute fa ON fa.attrelid = c.confrelid AND fa.attnum = c.confkey[1]
        WHERE c.conrelid = 'fby_change_set'::regclass AND c.contype = 'f'
        ORDER BY a.attname`));
      deq(constraints, [
        { column: 'reissued_from', referenced_table: 'fby_change_set', referenced_column: 'id' },
        { column: 'superseded_by', referenced_table: 'fby_change_set', referenced_column: 'id' },
      ]);
    });

    it('should record change set entities for data frames', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES (1, 'Park', 1, 'park_v1', 'get_park_v1_aggregate'), (2, 'Park', 2, 'park_v2', 'get_park_v2_aggregate')");
        await tx.query("INSERT INTO fby_change_set (id, description, effective) VALUES (1, 'Park updates', now()), (2, 'More park updates', now())");
        await tx.query("INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES (1, 1, 'SET'), (1, 1, 'SET'), (1, 2, 'SET')");
        await tx.query("INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES (1, 1, 'SET'), (2, 1, 'SET')");
      });

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT change_set_id, entity_id FROM fby_change_set_entity ORDER BY change_set_id, entity_id'));
      deq(rows, [
        { change_set_id: 1, entity_id: 1 },
        { change_set_id: 1, entity_id: 2 },
        { change_set_id: 2, entity_id: 1 },
      ]);
    });

    it('should cascade deletes to change set entities', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query("INSERT INTO fby_entity (id, name, version, table_name, aggregate_function) VALUES (1, 'Park', 1, 'park_v1', 'get_park_v1_aggregate')");
        await tx.query("INSERT INTO fby_change_set (id, description, effective) VALUES (1, 'Park updates', now())");
        await tx.query("INSERT INTO fby_data_frame (change_set_id, entity_id, action) VALUES (1, 1, 'SET')");
        await tx.query('DELETE FROM fby_change_set');
      });

      const { rows } = await filby.withTransaction((tx) => tx.query('SELECT * FROM fby_change_set_entity'));
      eq(rows.length, 0);
    });

    it('should default last modified date to now', async () => {
      const checkpoint = await getDatabaseTime();

      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_change_set (id, description, effective) VALUES
          (1, 'Countries', '2020-04-05T00:00:00.000Z')`);
      });

      const changeSet = await filby.getChangeSet(1);
      ok(changeSet.lastModified >= checkpoint, `${changeSet.lastModified.getTime()} was less than ${checkpoint.getTime()}`);
    });

    it('should default entity tag to random hex', async () => {
      await filby.withTransaction(async (tx) => {
        await tx.query(`INSERT INTO fby_change_set (id, description, effective) VALUES
          (1, 'Countries', '2020-04-05T00:00:00.000Z')`);
      });

      const changeSet = await filby.getChangeSet(1);
      match(changeSet.entityTag, /^[a-f|0-9]{20}$/);
    });
  });
});
