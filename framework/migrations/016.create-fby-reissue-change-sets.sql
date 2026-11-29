START TRANSACTION;

CREATE TABLE fby_change_set_counter (
  last_id INTEGER NOT NULL
);

INSERT INTO fby_change_set_counter (last_id)
SELECT CASE WHEN is_called THEN last_value ELSE last_value - 1 END FROM fby_change_set_id_seq;

ALTER TABLE fby_change_set ALTER COLUMN id DROP DEFAULT;
DROP SEQUENCE fby_change_set_id_seq;

CREATE FUNCTION fby_next_change_set_id() RETURNS INTEGER
AS $$
  UPDATE fby_change_set_counter SET last_id = last_id + 1 RETURNING last_id;
$$ LANGUAGE sql;

CREATE FUNCTION fby_reissue_change_sets() RETURNS VOID
AS $$
DECLARE
  v_first RECORD;
  v_last_id INTEGER;
  v_superseded RECORD;
  v_reissued_id INTEGER;
  v_entity RECORD;
  v_table TEXT;
  v_columns TEXT;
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

  IF v_first.id IS NULL THEN
    RETURN;
  END IF;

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
      SELECT DISTINCT e.id, e.name, e.version
      FROM fby_data_frame f
      INNER JOIN fby_entity e ON e.id = f.entity_id
      WHERE f.change_set_id = v_superseded.id
      ORDER BY e.id
    LOOP
      v_table := lower(regexp_replace(v_entity.name || ' v' || v_entity.version, '\s', '_', 'g'));

      SELECT string_agg(format('%I', name), ', ' ORDER BY position)
      INTO v_columns
      FROM fby_entity_field
      WHERE entity_id = v_entity.id;

      EXECUTE format(
        'WITH frames AS (SELECT f.id, f.action, nextval(pg_get_serial_sequence(''fby_data_frame'', ''id'')) AS reissued_frame_id FROM fby_data_frame f WHERE f.change_set_id = $1 AND f.entity_id = $2 ORDER BY f.id), '
        'reissued_frames AS (INSERT INTO fby_data_frame (id, change_set_id, entity_id, action) SELECT reissued_frame_id, $3, $2, action FROM frames) '
        'INSERT INTO %I (fby_frame_id, fby_change_set_id, fby_action, %s) SELECT f.reissued_frame_id, $3, f.action, %s FROM frames f INNER JOIN %I x ON x.fby_frame_id = f.id',
        v_table, v_columns, v_columns, v_table
      ) USING v_superseded.id, v_entity.id, v_reissued_id;

      PERFORM fby_notify_add_change_set(v_entity.name, v_entity.version);
    END LOOP;

    UPDATE fby_change_set SET superseded_by = v_reissued_id WHERE id = v_superseded.id;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
