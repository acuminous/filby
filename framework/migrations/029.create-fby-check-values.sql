START TRANSACTION;

CREATE FUNCTION fby_check_values(p_entity_id INTEGER, p_rows JSON) RETURNS TABLE (row_number BIGINT, field TEXT, value TEXT, fault TEXT)
AS $$
DECLARE
  v_table TEXT;
  v_unconstrained TEXT;
  v_altered TEXT;
  v_comparisons TEXT;
BEGIN
  SELECT e.table_name INTO v_table FROM fby_entity e WHERE e.id = p_entity_id;

  SELECT
    string_agg(format('%I %I.%I', a.attname, n.nspname, t.typname), ', ' ORDER BY a.attnum),
    string_agg(format('u.%I IS DISTINCT FROM c.%I', a.attname, a.attname), ' OR ' ORDER BY a.attnum),
    string_agg(format('(%s, %L, r.value->>%L, c.%I::text, %L, u.%I IS DISTINCT FROM c.%I)', a.attnum, COALESCE(f.given_name, f.name), a.attname, a.attname, f.type, a.attname, a.attname), ', ' ORDER BY a.attnum)
  INTO v_unconstrained, v_altered, v_comparisons
  FROM pg_attribute a
  INNER JOIN pg_type t ON t.oid = a.atttypid
  INNER JOIN pg_namespace n ON n.oid = t.typnamespace
  INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = a.attname
  WHERE a.attrelid = to_regclass(quote_ident(v_table))
    AND a.atttypmod <> -1
    AND NOT a.attisdropped;

  IF v_unconstrained IS NOT NULL THEN
    RETURN QUERY EXECUTE format($query$
      SELECT r.ordinality, x.field, x.value, format('would be stored as ''%%s'' to fit %%s', x.stored, x.type)
      FROM json_array_elements($1) WITH ORDINALITY r
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
      CROSS JOIN LATERAL json_to_record(r.value) AS u (%2$s)
      CROSS JOIN LATERAL (VALUES %4$s) AS x (position, field, value, stored, type, altered)
      WHERE (%3$s)
        AND x.altered
      ORDER BY r.ordinality, x.position
    $query$, v_table, v_unconstrained, v_altered, v_comparisons) USING p_rows;
  END IF;
END;
$$ LANGUAGE plpgsql STABLE;

END TRANSACTION;
