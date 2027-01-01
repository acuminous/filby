START TRANSACTION;

CREATE OR REPLACE FUNCTION fby_create_aggregate_function(p_entity_id INTEGER) RETURNS VOID
AS $$
DECLARE
  v_entity RECORD;
  v_columns TEXT;
  v_fields TEXT;
  v_outputs TEXT;
  v_keys TEXT;
  v_key_order TEXT;
BEGIN
  SELECT id, name, version, table_name, aggregate_function INTO v_entity
  FROM fby_entity
  WHERE id = p_entity_id;

  SELECT
    string_agg(format('%I %s', name, type), ', ' ORDER BY position),
    string_agg(format('x.%I', name), ', ' ORDER BY position),
    string_agg(format('a.%I', name), ', ' ORDER BY position)
  INTO v_columns, v_fields, v_outputs
  FROM fby_entity_field
  WHERE entity_id = v_entity.id;

  SELECT
    string_agg(format('%I', name), ', ' ORDER BY position),
    string_agg(format('x.%I ASC', name), ', ' ORDER BY position)
  INTO v_keys, v_key_order
  FROM fby_entity_field
  WHERE entity_id = v_entity.id
    AND identity;

  EXECUTE format(
    'CREATE OR REPLACE FUNCTION %I(p_change_set_id INTEGER) RETURNS TABLE (%s) AS %L LANGUAGE sql STABLE',
    v_entity.aggregate_function,
    v_columns,
    format($function$
      WITH specified_change_set AS (
        SELECT * FROM fby_change_set cs
        WHERE cs.id = p_change_set_id
      ), aggregated AS (
        SELECT
          DISTINCT ON (%s)
          x.fby_action,
          %s
        FROM
          specified_change_set scs,
          %I x
        INNER JOIN fby_change_set cs ON cs.id = x.fby_change_set_id
        WHERE x.fby_change_set_id <= p_change_set_id
          AND cs.effective <= scs.effective
        ORDER BY
          %s,
          cs.effective DESC,
          x.fby_change_set_id DESC,
          x.fby_frame_id DESC
      )
      SELECT %s
      FROM aggregated a
      WHERE a.fby_action <> 'DELETE';
    $function$, v_keys, v_fields, v_entity.table_name, v_key_order, v_outputs)
  );
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION fby_create_key_index(p_entity_id INTEGER) RETURNS VOID
AS $$
DECLARE
  v_table_name TEXT;
  v_keys TEXT;
BEGIN
  SELECT table_name INTO v_table_name
  FROM fby_entity
  WHERE id = p_entity_id;

  SELECT string_agg(format('%I', name), ', ' ORDER BY position)
  INTO v_keys
  FROM fby_entity_field
  WHERE entity_id = p_entity_id
    AND identity;

  EXECUTE format('CREATE INDEX ON %I (%s)', v_table_name, v_keys);
END;
$$ LANGUAGE plpgsql;

SELECT fby_create_aggregate_function(id), fby_create_key_index(id) FROM fby_entity ORDER BY id;

END TRANSACTION;
