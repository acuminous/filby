START TRANSACTION;

DO $$
DECLARE
  v_entity RECORD;
  v_table TEXT;
  v_keys TEXT;
  v_key_constraints TEXT;
  v_constraint_suffix TEXT;
  v_constraint TEXT;
  v_expression TEXT;
BEGIN
  FOR v_entity IN SELECT id, name, version, table_name FROM fby_entity ORDER BY id LOOP
    v_table := v_entity.table_name;

    SELECT
      string_agg(format('%I', name), ', ' ORDER BY position),
      string_agg(format('ALTER COLUMN %I SET NOT NULL', name), ', ' ORDER BY position),
      string_agg(name, '_' ORDER BY position)
    INTO v_keys, v_key_constraints, v_constraint_suffix
    FROM fby_entity_field
    WHERE entity_id = v_entity.id
      AND identity;

    EXECUTE format('ALTER TABLE %I ADD COLUMN fby_change_set_id INTEGER, ADD COLUMN fby_action fby_action_type', v_table);
    EXECUTE format('UPDATE %I x SET fby_change_set_id = f.change_set_id, fby_action = f.action FROM fby_data_frame f WHERE f.id = x.fby_frame_id', v_table);

    EXECUTE format(
      'WITH extra AS (DELETE FROM %I WHERE fby_frame_id IN (SELECT fby_frame_id FROM (SELECT fby_frame_id, row_number() OVER (PARTITION BY fby_change_set_id, %s ORDER BY fby_frame_id DESC) AS position FROM %I) x WHERE position > 1) RETURNING fby_frame_id) DELETE FROM fby_data_frame WHERE id IN (SELECT fby_frame_id FROM extra)',
      v_table, v_keys, v_table
    );

    FOR v_constraint IN
      SELECT c.conname
      FROM pg_constraint c
      INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attname = 'fby_frame_id'
      WHERE c.conrelid = to_regclass(format('%I', v_table))
        AND a.attnum = ANY (c.conkey)
        AND (c.contype = 'u' OR (c.contype = 'f' AND c.confrelid = 'fby_data_frame'::regclass))
    LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_table, v_constraint);
    END LOOP;

    FOR v_constraint, v_expression IN
      SELECT c.conname, regexp_replace(pg_get_constraintdef(c.oid), '^CHECK ', '')
      FROM pg_constraint c
      WHERE c.conrelid = to_regclass(format('%I', v_table))
        AND c.contype = 'c'
    LOOP
      EXECUTE format('ALTER TABLE %I DROP CONSTRAINT %I', v_table, v_constraint);
      EXECUTE format('ALTER TABLE %I ADD CONSTRAINT %I CHECK (fby_action = ''DELETE'' OR %s)', v_table, v_constraint, v_expression);
    END LOOP;

    EXECUTE format(
      'ALTER TABLE %I ALTER COLUMN fby_change_set_id SET NOT NULL, ALTER COLUMN fby_action SET NOT NULL, %s, ADD CONSTRAINT %I FOREIGN KEY (fby_frame_id, fby_change_set_id, fby_action) REFERENCES fby_data_frame (id, change_set_id, action) ON DELETE CASCADE, ADD CONSTRAINT %I UNIQUE (fby_change_set_id, %s)',
      v_table, v_key_constraints, 'fk_' || v_table || '_fby_data_frame', 'uniq_' || v_table || '_fby_change_set_id_' || v_constraint_suffix, v_keys
    );
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
