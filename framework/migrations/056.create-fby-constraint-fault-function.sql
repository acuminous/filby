START TRANSACTION;

CREATE FUNCTION fby_constraint_fault(p_entity_id INTEGER, p_constraint TEXT, p_data JSON) RETURNS TABLE (field TEXT, fault TEXT, check_name TEXT)
AS $$
#variable_conflict use_column
DECLARE
  v_fields TEXT[];
  v_field RECORD;
  v_name TEXT;
BEGIN
  SELECT ARRAY(
    SELECT a.attname::TEXT
    FROM unnest(c.conkey) k
    INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k
    WHERE a.attname <> 'fby_action'
    ORDER BY a.attnum
  ) INTO v_fields
  FROM pg_constraint c
  INNER JOIN fby_entity e ON c.conrelid = to_regclass(quote_ident(e.table_name))
  WHERE e.id = p_entity_id
    AND c.conname = p_constraint
    AND c.contype = 'c';

  IF NOT FOUND THEN
    RETURN;
  END IF;

  SELECT k.name INTO check_name
  FROM fby_entity_check k
  WHERE k.entity_id = p_entity_id
    AND left('chk_' || k.name, 63) = p_constraint;

  v_name := COALESCE(check_name, p_constraint);

  fault := format('This row fails the check ''%s''.', v_name);

  IF cardinality(v_fields) = 1 THEN
    field := v_fields[1];

    SELECT COALESCE(f.given_name, f.name) AS name, f.type ~ '\]\s*$' AS listed INTO v_field
    FROM fby_entity_field f
    WHERE f.entity_id = p_entity_id
      AND f.name = field;

    IF p_constraint = left('not_null_' || field, 63) THEN
      fault := fby_missing_value_fault(p_entity_id, field);
    ELSIF p_constraint = left('json_number_' || field, 63) THEN
      fault := fby_value_fault(v_field.name, p_data->>field, v_field.listed, 'is not', 'between -9007199254740991 and 9007199254740991');
    ELSIF p_data->>field IS NOT NULL THEN
      fault := format('%s ''%s'' fails the check ''%s''.', v_field.name, p_data->>field, v_name);
    END IF;
  END IF;

  RETURN NEXT;
END;
$$ LANGUAGE plpgsql STABLE;

END TRANSACTION;
