START TRANSACTION;

CREATE OR REPLACE FUNCTION fby_reissue_change_sets() RETURNS VOID
AS $$
DECLARE
  v_first RECORD;
  v_last_id INTEGER;
  v_superseded RECORD;
  v_reissued_id INTEGER;
  v_entity RECORD;
  v_columns TEXT;
  v_reissued RECORD;
  v_earlier INTEGER[];
BEGIN
  SELECT id, effective INTO v_first
  FROM (
    SELECT id, effective, min(effective) OVER (ORDER BY id ROWS BETWEEN 1 FOLLOWING AND UNBOUNDED FOLLOWING) AS following_effective
    FROM fby_change_set
    WHERE superseded_by IS NULL
  ) cs
  WHERE following_effective < effective
  ORDER BY effective, id
  LIMIT 1;

  IF v_first.id IS NOT NULL THEN
    SELECT last_id INTO v_last_id FROM fby_change_set_counter;

    FOR v_superseded IN
      SELECT cs.id, cs.description, cs.effective, cs.migration
      FROM fby_change_set cs
      WHERE cs.superseded_by IS NULL
        AND (cs.effective, cs.id) >= (v_first.effective, v_first.id)
        AND cs.id <= v_last_id
      ORDER BY cs.effective, cs.id
    LOOP
      INSERT INTO fby_change_set (id, effective, description, reissued_from, migration) VALUES
      (fby_next_change_set_id(), v_superseded.effective, v_superseded.description, v_superseded.id, v_superseded.migration)
      RETURNING id INTO v_reissued_id;

      FOR v_entity IN
        SELECT DISTINCT e.id, e.name, e.version, e.table_name
        FROM fby_data_frame f
        INNER JOIN fby_entity e ON e.id = f.entity_id
        WHERE f.change_set_id = v_superseded.id
        ORDER BY e.id
      LOOP
        SELECT string_agg(format('%I', name), ', ' ORDER BY position)
        INTO v_columns
        FROM fby_entity_field
        WHERE entity_id = v_entity.id;

        EXECUTE format(
          'WITH frames AS (SELECT f.id, f.action, nextval(pg_get_serial_sequence(''fby_data_frame'', ''id'')) AS reissued_frame_id FROM fby_data_frame f WHERE f.change_set_id = $1 AND f.entity_id = $2 ORDER BY f.id), '
          'reissued_frames AS (INSERT INTO fby_data_frame (id, change_set_id, entity_id, action) SELECT reissued_frame_id, $3, $2, action FROM frames) '
          'INSERT INTO %I (fby_frame_id, fby_change_set_id, fby_action, %s) SELECT f.reissued_frame_id, $3, f.action, %s FROM frames f INNER JOIN %I x ON x.fby_frame_id = f.id',
          v_entity.table_name, v_columns, v_columns, v_entity.table_name
        ) USING v_superseded.id, v_entity.id, v_reissued_id;

        PERFORM fby_notify_add_change_set(v_reissued_id, v_entity.name, v_entity.version);
      END LOOP;

      UPDATE fby_change_set SET superseded_by = v_reissued_id WHERE id = v_superseded.id;
    END LOOP;

    FOR v_reissued IN
      SELECT cs.id, cs.effective, cs.reissued_from
      FROM fby_change_set cs
      WHERE cs.id > v_last_id
        AND NOT EXISTS (SELECT 1 FROM fby_change_set l WHERE l.superseded_by IS NULL AND l.effective = cs.effective AND l.id > cs.id)
      ORDER BY cs.id
    LOOP
      SELECT array_agg(COALESCE(cs.superseded_by, cs.id)) INTO v_earlier
      FROM fby_change_set cs
      WHERE cs.id <= v_last_id
        AND cs.id > (SELECT min(d.reissued_from) FROM fby_change_set d WHERE d.id > v_last_id AND d.effective = v_reissued.effective)
        AND cs.effective < v_reissued.effective
        AND (cs.superseded_by IS NULL OR cs.superseded_by > v_last_id);

      IF v_earlier IS NOT NULL THEN
        PERFORM fby_check_references(v_earlier, v_reissued.id);
      END IF;
    END LOOP;
  END IF;

  DELETE FROM fby_frame_location;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
