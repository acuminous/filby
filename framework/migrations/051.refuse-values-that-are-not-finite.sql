START TRANSACTION;

CREATE OR REPLACE FUNCTION fby_check_values(p_entity_id INTEGER, p_rows JSON) RETURNS TABLE (row_number BIGINT, field TEXT, value TEXT, fault TEXT)
AS $$
DECLARE
  v_table TEXT;
  v_unconstrained TEXT;
  v_altered TEXT;
  v_comparisons TEXT;
  v_bounded TEXT;
  v_zoned TEXT;
  v_moved TEXT;
  v_converted JSONB;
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

  SELECT string_agg(format('(%s, %L, r.value->>%L, %L, %s)', a.attnum, COALESCE(f.given_name, f.name), a.attname, f.type, CASE
    WHEN t.typcategory = 'A' THEN format('EXISTS (SELECT 1 FROM unnest(c.%I) e WHERE %s)', a.attname, format(b.unbounded, 'e'))
    ELSE format(b.unbounded, format('c.%I', a.attname))
  END), ', ' ORDER BY a.attnum)
  INTO v_bounded
  FROM pg_attribute a
  INNER JOIN pg_type t ON t.oid = a.atttypid
  INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = a.attname
  INNER JOIN (VALUES
    ('float4'::regtype, $test$%s::text IN ('NaN', 'Infinity', '-Infinity')$test$),
    ('float8'::regtype, $test$%s::text IN ('NaN', 'Infinity', '-Infinity')$test$),
    ('numeric'::regtype, $test$%s::text IN ('NaN', 'Infinity', '-Infinity')$test$),
    ('timestamptz'::regtype, 'NOT isfinite(%s)'),
    ('timestamp'::regtype, 'NOT isfinite(%s)'),
    ('date'::regtype, 'NOT isfinite(%s)')
  ) AS b (type, unbounded) ON b.type = CASE WHEN t.typcategory = 'A' THEN t.typelem ELSE t.oid END
  WHERE a.attrelid = to_regclass(quote_ident(v_table))
    AND NOT a.attisdropped;

  IF v_bounded IS NOT NULL THEN
    RETURN QUERY EXECUTE format($query$
      SELECT r.ordinality, x.field, x.value, format('is not a finite value, which a %%s field needs', x.type)
      FROM json_array_elements($1) WITH ORDINALITY r
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
      CROSS JOIN LATERAL (VALUES %2$s) AS x (position, field, value, type, unbounded)
      WHERE x.unbounded
      ORDER BY r.ordinality, x.position
    $query$, v_table, v_bounded) USING p_rows;
  END IF;

  SELECT
    string_agg(format('c.%I::text', z.name), ', ' ORDER BY z.position),
    string_agg(format('c.%I IS DISTINCT FROM (o.value->>%s)::%s', z.name, z.position - 1, z.type), ' OR ' ORDER BY z.position),
    string_agg(format('(%s, %L, r.value->>%L, %L, c.%I IS DISTINCT FROM (o.value->>%s)::%s)', z.position, z.given_name, z.name, z.given_type, z.name, z.position - 1, z.type), ', ' ORDER BY z.position)
  INTO v_zoned, v_moved, v_comparisons
  FROM (
    SELECT a.attname AS name, COALESCE(f.given_name, f.name) AS given_name, f.type AS given_type, format('%I.%I', n.nspname, t.typname) AS type, row_number() OVER (ORDER BY a.attnum) AS position
    FROM pg_attribute a
    INNER JOIN pg_type t ON t.oid = a.atttypid
    INNER JOIN pg_namespace n ON n.oid = t.typnamespace
    INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = a.attname
    WHERE a.attrelid = to_regclass(quote_ident(v_table))
      AND CASE WHEN t.typcategory = 'A' THEN t.typelem ELSE t.oid END IN ('timestamptz'::regtype, 'timetz'::regtype, 'tstzrange'::regtype, 'tstzmultirange'::regtype)
      AND NOT a.attisdropped
  ) z;

  IF v_zoned IS NOT NULL THEN
    EXECUTE format($query$
      SELECT jsonb_agg(jsonb_build_array(%2$s) ORDER BY r.ordinality)
      FROM json_array_elements($1) WITH ORDINALITY r
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
    $query$, v_table, v_zoned) INTO v_converted USING p_rows;

    SET LOCAL TimeZone = 'Etc/GMT+12';

    RETURN QUERY EXECUTE format($query$
      SELECT r.ordinality, x.field, x.value, format('has no time zone or offset, which a %%s field needs', x.type)
      FROM json_array_elements($1) WITH ORDINALITY r
      INNER JOIN jsonb_array_elements($2) WITH ORDINALITY o ON o.ordinality = r.ordinality
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
      CROSS JOIN LATERAL (VALUES %3$s) AS x (position, field, value, type, moved)
      WHERE (%2$s)
        AND x.moved
      ORDER BY r.ordinality, x.position
    $query$, v_table, v_moved, v_comparisons) USING p_rows, v_converted;
  END IF;
END;
$$ LANGUAGE plpgsql SET TimeZone = 'UTC';

END TRANSACTION;
