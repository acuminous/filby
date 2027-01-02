START TRANSACTION;

CREATE FUNCTION fby_describe_input_fault(p_entity_id INTEGER, p_field TEXT, p_value JSON, p_state TEXT) RETURNS TEXT
AS $$
DECLARE
  v_field RECORD;
  v_value CONSTANT TEXT := p_value #>> '{}';
  v_listed BOOLEAN;
  v_precision INTEGER;
  v_scale INTEGER;
  v_limit TEXT;
BEGIN
  SELECT
    COALESCE(f.given_name, f.name) AS name,
    f.type AS declared,
    regexp_replace(f.type, '(\s*\[\s*\])+\s*$', '') AS declared_item,
    t.typcategory = 'A' AS list,
    CASE WHEN t.typcategory = 'A' THEN t.typelem ELSE t.oid END AS type,
    a.atttypmod AS modifier
  INTO v_field
  FROM fby_entity e
  INNER JOIN fby_entity_field f ON f.entity_id = e.id
  INNER JOIN pg_attribute a ON a.attrelid = to_regclass(quote_ident(e.table_name)) AND a.attname = f.name
  INNER JOIN pg_type t ON t.oid = a.atttypid
  WHERE e.id = p_entity_id
    AND f.name = p_field;

  v_listed := v_field.list;

  IF v_listed AND json_typeof(p_value) <> 'array' THEN
    BEGIN
      PERFORM v_value::TEXT[];
    EXCEPTION
      WHEN OTHERS THEN RETURN fby_value_fault(v_field.name, v_value, FALSE, 'is not', 'a valid ' || v_field.declared);
    END;
  END IF;

  IF p_state = '22001' AND v_field.type IN ('varchar'::regtype, 'bpchar'::regtype) AND v_field.modifier > 4 THEN
    RETURN fby_value_fault(v_field.name, v_value, v_listed, 'is longer than', format('%s %s', v_field.modifier - 4, CASE WHEN v_field.modifier = 5 THEN 'character' ELSE 'characters' END));
  END IF;

  IF p_state = '22003' THEN
    IF v_field.type = 'numeric'::regtype AND v_field.modifier > 4 THEN
      v_precision := ((v_field.modifier - 4) >> 16) & 65535;
      v_scale := (v_field.modifier - 4) & 2047;
      v_limit := CASE WHEN v_scale <= 1023 THEN trunc((power(10::NUMERIC, v_precision) - 1) / power(10::NUMERIC, v_scale), v_scale)::TEXT END;
    ELSE
      v_limit := CASE v_field.type
        WHEN 'int2'::regtype THEN '32767'
        WHEN 'int4'::regtype THEN '2147483647'
        WHEN 'int8'::regtype THEN '9223372036854775807'
        WHEN 'float4'::regtype THEN '3.4028235e+38'
        WHEN 'float8'::regtype THEN '1.7976931348623157e+308'
      END;
    END IF;

    IF v_limit IS NOT NULL THEN
      RETURN fby_value_fault(v_field.name, v_value, v_listed, 'is not', format('between %s and %s', CASE
        WHEN v_field.type = 'int2'::regtype THEN '-32768'
        WHEN v_field.type = 'int4'::regtype THEN '-2147483648'
        WHEN v_field.type = 'int8'::regtype THEN '-9223372036854775808'
        ELSE '-' || v_limit
      END, v_limit));
    END IF;
  END IF;

  RETURN fby_value_fault(v_field.name, v_value, v_listed, 'is not', fby_valid_kind(v_field.type, v_field.declared_item));
END;
$$ LANGUAGE plpgsql STABLE;

END TRANSACTION;
