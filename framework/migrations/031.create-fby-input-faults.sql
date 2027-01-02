START TRANSACTION;

CREATE FUNCTION fby_input_fault(p_table TEXT, p_field TEXT, p_value JSON, p_parsed BOOLEAN, OUT state TEXT, OUT message TEXT)
AS $$
BEGIN
  EXECUTE format('SELECT json_populate_record(null::%I, json_build_object(%L::text, $1))', p_table, p_field) USING CASE WHEN p_parsed THEN (p_value #>> '{}')::JSON ELSE p_value END;
EXCEPTION
  WHEN OTHERS THEN
    state := SQLSTATE;
    message := SQLERRM;
END;
$$ LANGUAGE plpgsql;

CREATE FUNCTION fby_input_faults(p_entity_id INTEGER, p_rows JSON, p_json_fields TEXT[] DEFAULT NULL) RETURNS TABLE (row_number BIGINT, field TEXT, value TEXT, fault TEXT)
AS $$
DECLARE
  v_table TEXT;
BEGIN
  SELECT e.table_name INTO v_table FROM fby_entity e WHERE e.id = p_entity_id;

  BEGIN
    EXECUTE format('SELECT count(c) FROM json_array_elements($1) r CROSS JOIN LATERAL json_populate_record(null::%I, fby_parse_json_cells(r.value, $2)) c', v_table) USING p_rows, p_json_fields;
    RETURN;
  EXCEPTION
    WHEN OTHERS THEN NULL;
  END;

  RETURN QUERY
  WITH cell AS (
    SELECT r.ordinality AS row_number, f.position, c.key AS field, c.value::TEXT AS value, c.key = ANY (p_json_fields) AND json_typeof(c.value) = 'string' AS parsed
    FROM json_array_elements(p_rows) WITH ORDINALITY r
    CROSS JOIN LATERAL json_each(r.value) c
    INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = c.key
    WHERE json_typeof(c.value) <> 'null'
  ), tested AS MATERIALIZED (
    SELECT d.field, d.value, i.state, i.message
    FROM (SELECT DISTINCT c.field, c.value, c.parsed FROM cell c) d
    CROSS JOIN LATERAL fby_input_fault(v_table, d.field, d.value::JSON, COALESCE(d.parsed, FALSE)) i
  )
  SELECT c.row_number, c.field, c.value::JSON #>> '{}', CASE WHEN t.state LIKE '22%' THEN fby_describe_input_fault(p_entity_id, c.field, c.value::JSON, t.state) ELSE 'PostgreSQL refused this row: ' || t.message END
  FROM cell c
  INNER JOIN tested t ON t.field = c.field AND t.value = c.value
  WHERE t.state IS NOT NULL
  ORDER BY c.row_number, c.position;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
