START TRANSACTION;

DROP FUNCTION fby_check_values(INTEGER, JSON);

CREATE FUNCTION fby_check_values(p_entity_id INTEGER, p_rows JSON) RETURNS TABLE (row_number BIGINT, field TEXT, value TEXT, fault TEXT, kind TEXT)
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
    string_agg(format('(%s, %L, r.value->>%L, fby_value_fault(%L, r.value->>%L, %L, %L, %L), u.%I IS DISTINCT FROM c.%I)', a.attnum, a.attname, a.attname, COALESCE(f.given_name, f.name), a.attname, k.listed, w.words[1], w.words[2], a.attname, a.attname), ', ' ORDER BY a.attnum)
  INTO v_unconstrained, v_altered, v_comparisons
  FROM pg_attribute a
  INNER JOIN pg_type t ON t.oid = a.atttypid
  INNER JOIN pg_namespace n ON n.oid = t.typnamespace
  INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = a.attname
  CROSS JOIN LATERAL (SELECT t.typcategory = 'A' AS listed, CASE WHEN t.typcategory = 'A' THEN t.typelem ELSE t.oid END AS type, (a.atttypmod - 4) & 2047 AS scale) k
  CROSS JOIN LATERAL (SELECT CASE
    WHEN k.type = 'numeric'::regtype AND k.scale = 0 THEN ARRAY['is not', 'a valid whole number']
    WHEN k.type = 'numeric'::regtype AND k.scale <= 1023 THEN ARRAY['has more than', format('%s decimal %s', k.scale, CASE WHEN k.scale = 1 THEN 'place' ELSE 'places' END)]
    WHEN k.type IN ('timestamptz'::regtype, 'timestamp'::regtype, 'timetz'::regtype, 'time'::regtype) AND a.atttypmod = 0 THEN ARRAY['is not', 'in whole seconds']
    WHEN k.type IN ('timestamptz'::regtype, 'timestamp'::regtype, 'timetz'::regtype, 'time'::regtype) THEN ARRAY['has more than', format('%s decimal %s in its seconds', a.atttypmod, CASE WHEN a.atttypmod = 1 THEN 'place' ELSE 'places' END)]
    WHEN k.type IN ('varchar'::regtype, 'bpchar'::regtype) THEN ARRAY['is longer than', format('%s %s', a.atttypmod - 4, CASE WHEN a.atttypmod = 5 THEN 'character' ELSE 'characters' END)]
    ELSE ARRAY['is not', 'a valid ' || regexp_replace(f.type, '(\s*\[\s*\])+\s*$', '')]
  END AS words) w
  WHERE a.attrelid = to_regclass(quote_ident(v_table))
    AND a.atttypmod <> -1
    AND NOT a.attisdropped;

  IF v_unconstrained IS NOT NULL THEN
    RETURN QUERY EXECUTE format($query$
      SELECT r.ordinality, x.field, x.value, x.fault, 'altered'
      FROM json_array_elements($1) WITH ORDINALITY r
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
      CROSS JOIN LATERAL json_to_record(r.value) AS u (%2$s)
      CROSS JOIN LATERAL (VALUES %4$s) AS x (position, field, value, fault, altered)
      WHERE (%3$s)
        AND x.altered
      ORDER BY r.ordinality, x.position
    $query$, v_table, v_unconstrained, v_altered, v_comparisons) USING p_rows;
  END IF;

  SELECT string_agg(format('(%s, %L, r.value->>%L, fby_value_fault(%L, r.value->>%L, %L, ''is not'', %L), %s)', a.attnum, a.attname, a.attname, COALESCE(f.given_name, f.name), a.attname, t.typcategory = 'A', fby_valid_kind(b.type, f.type), CASE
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
      SELECT r.ordinality, x.field, x.value, x.fault, 'unbounded'
      FROM json_array_elements($1) WITH ORDINALITY r
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
      CROSS JOIN LATERAL (VALUES %2$s) AS x (position, field, value, fault, unbounded)
      WHERE x.unbounded
      ORDER BY r.ordinality, x.position
    $query$, v_table, v_bounded) USING p_rows;
  END IF;

  SELECT
    string_agg(format('c.%I::text', z.name), ', ' ORDER BY z.position),
    string_agg(format('c.%I IS DISTINCT FROM (o.value->>%s)::%s', z.name, z.position - 1, z.type), ' OR ' ORDER BY z.position),
    string_agg(format('(%s, %L, r.value->>%L, format(''%%s ''''%%s'''' has no time zone. Add one, such as Z or +01:00.'', %L::text, r.value->>%L), c.%I IS DISTINCT FROM (o.value->>%s)::%s)', z.position, z.name, z.name, z.given_name, z.name, z.name, z.position - 1, z.type), ', ' ORDER BY z.position)
  INTO v_zoned, v_moved, v_comparisons
  FROM (
    SELECT a.attname AS name, COALESCE(f.given_name, f.name) AS given_name, format('%I.%I', n.nspname, t.typname) AS type, row_number() OVER (ORDER BY a.attnum) AS position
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
      SELECT r.ordinality, x.field, x.value, x.fault, 'time zone'
      FROM json_array_elements($1) WITH ORDINALITY r
      INNER JOIN jsonb_array_elements($2) WITH ORDINALITY o ON o.ordinality = r.ordinality
      CROSS JOIN LATERAL json_populate_record(null::%1$I, r.value) c
      CROSS JOIN LATERAL (VALUES %3$s) AS x (position, field, value, fault, moved)
      WHERE (%2$s)
        AND x.moved
      ORDER BY r.ordinality, x.position
    $query$, v_table, v_moved, v_comparisons) USING p_rows, v_converted;
  END IF;
END;
$$ LANGUAGE plpgsql SET TimeZone = 'UTC';

END TRANSACTION;
