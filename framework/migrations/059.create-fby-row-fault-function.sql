START TRANSACTION;

CREATE FUNCTION fby_row_fault(p_entity_id INTEGER, p_data JSON, p_json_fields TEXT[], p_state TEXT, p_constraint TEXT, p_column TEXT, p_message TEXT) RETURNS TEXT
AS $$
DECLARE
  v_fault TEXT;
BEGIN
  SELECT f.fault INTO v_fault
  FROM fby_input_faults(p_entity_id, json_build_array(p_data), p_json_fields) f
  LIMIT 1;

  IF v_fault IS NULL AND p_state = '23514' THEN
    SELECT f.fault INTO v_fault
    FROM fby_constraint_fault(p_entity_id, p_constraint, p_data) f;
  END IF;

  IF v_fault IS NULL AND p_state = '23502' THEN
    v_fault := fby_missing_value_fault(p_entity_id, p_column);
  END IF;

  IF v_fault IS NULL AND p_state = '23505' AND EXISTS (
    SELECT 1
    FROM pg_constraint c
    INNER JOIN fby_entity e ON c.conrelid = to_regclass(quote_ident(e.table_name))
    WHERE e.id = p_entity_id
      AND c.conname = p_constraint
      AND c.contype = 'u'
      AND ARRAY(
        SELECT a.attname::TEXT
        FROM unnest(c.conkey) k
        INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k
        ORDER BY 1
      ) = ARRAY(
        SELECT 'fby_change_set_id'
        UNION ALL
        SELECT f.name FROM fby_entity_field f WHERE f.entity_id = e.id AND f.identity
        ORDER BY 1
      )
  ) THEN
    v_fault := fby_duplicate_key_fault(p_entity_id, p_data);
  END IF;

  RETURN COALESCE(v_fault, 'PostgreSQL refused this row: ' || p_message);
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
