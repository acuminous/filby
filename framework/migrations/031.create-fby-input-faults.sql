START TRANSACTION;

CREATE FUNCTION fby_input_fault(p_table TEXT, p_field TEXT, p_value TEXT) RETURNS TEXT
AS $$
BEGIN
  EXECUTE format('SELECT json_populate_record(null::%I, json_build_object(%L::text, $1))', p_table, p_field) USING p_value;
  RETURN NULL;
EXCEPTION
  WHEN OTHERS THEN RETURN SQLERRM;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION fby_input_faults(p_entity_id INTEGER, p_rows JSON) RETURNS TABLE (row_number BIGINT, field TEXT, value TEXT, fault TEXT)
AS $$
DECLARE
  v_table TEXT;
BEGIN
  SELECT e.table_name INTO v_table FROM fby_entity e WHERE e.id = p_entity_id;

  BEGIN
    EXECUTE format('SELECT count(c) FROM json_array_elements($1) r CROSS JOIN LATERAL json_populate_record(null::%I, r.value) c', v_table) USING p_rows;
    RETURN;
  EXCEPTION
    WHEN OTHERS THEN NULL;
  END;

  RETURN QUERY
  WITH cell AS (
    SELECT r.ordinality AS row_number, f.position, c.key AS field, c.value
    FROM json_array_elements(p_rows) WITH ORDINALITY r
    CROSS JOIN LATERAL json_each_text(r.value) c
    INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = c.key
    WHERE c.value IS NOT NULL
  ), tested AS MATERIALIZED (
    SELECT d.field, d.value, fby_input_fault(v_table, d.field, d.value) AS fault
    FROM (SELECT DISTINCT c.field, c.value FROM cell c) d
  )
  SELECT c.row_number, c.field, c.value, t.fault
  FROM cell c
  INNER JOIN tested t ON t.field = c.field AND t.value = c.value
  WHERE t.fault IS NOT NULL
  ORDER BY c.row_number, c.position;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
