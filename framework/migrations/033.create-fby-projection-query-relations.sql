START TRANSACTION;

ALTER TABLE fby_projection ADD COLUMN query TEXT;

CREATE TABLE fby_projection_column (
  projection_id INTEGER REFERENCES fby_projection (id) ON DELETE CASCADE NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  PRIMARY KEY (projection_id, position),
  CONSTRAINT uniq_fby_projection_column_projection_id_name UNIQUE (projection_id, name)
);

CREATE FUNCTION fby_create_query_projection_function(p_projection_id INTEGER, p_filename TEXT, p_body TEXT) RETURNS VOID
AS $$
DECLARE
  v_projection RECORD;
  v_refused RECORD;
  v_columns TEXT;
  v_outputs TEXT;
BEGIN
  SELECT name || ' v' || version AS key, function_name INTO v_projection
  FROM fby_projection
  WHERE id = p_projection_id;

  IF position(';' IN p_body) > 0 THEN
    RAISE EXCEPTION '%: Projection ''%'' query must be a single SELECT, so it cannot contain a semicolon', p_filename, v_projection.key;
  END IF;

  BEGIN
    EXECUTE format(E'CREATE VIEW fby_projection_query AS SELECT q.* FROM (SELECT NULL::INTEGER AS p_fby_change_set_id) fby_arguments, LATERAL (%s\n) q', p_body);
  EXCEPTION
    WHEN OTHERS THEN RAISE EXCEPTION '%: Projection ''%'' query was refused by PostgreSQL: %', p_filename, v_projection.key, SQLERRM;
  END;

  INSERT INTO fby_projection_column (projection_id, position, name, type)
  SELECT p_projection_id, a.attnum, a.attname, format_type(a.atttypid, a.atttypmod)
  FROM pg_attribute a
  WHERE a.attrelid = 'fby_projection_query'::regclass
    AND a.attnum > 0;

  DROP VIEW fby_projection_query;

  SELECT regexp_replace(name, '^p_fby_', 'fby_') AS name INTO v_refused
  FROM fby_projection_column
  WHERE projection_id = p_projection_id
    AND name ~ '^(p_)?fby_'
  ORDER BY position
  LIMIT 1;

  IF v_refused.name IS NOT NULL THEN
    RAISE EXCEPTION '%: Projection ''%'' query column ''%'' uses a reserved name', p_filename, v_projection.key, v_refused.name;
  END IF;

  SELECT name, type INTO v_refused
  FROM fby_projection_column
  WHERE projection_id = p_projection_id
    AND type ~ '^time(\(\d+\))? with time zone'
  ORDER BY position
  LIMIT 1;

  IF v_refused.name IS NOT NULL THEN
    RAISE EXCEPTION '%: Projection ''%'' query column ''%'' cannot be ''%''. Use TIME or TIMESTAMP WITH TIME ZONE', p_filename, v_projection.key, v_refused.name, upper(v_refused.type);
  END IF;

  SELECT
    string_agg(format('%I %s', name, type), ', ' ORDER BY position),
    string_agg(format('q.%I', name), ', ' ORDER BY position)
  INTO v_columns, v_outputs
  FROM fby_projection_column
  WHERE projection_id = p_projection_id;

  EXECUTE format('CREATE FUNCTION %I(p_fby_change_set_id INTEGER) RETURNS TABLE (%s) AS %L LANGUAGE sql STABLE', v_projection.function_name, v_columns, format(E'SELECT %s FROM (%s\n) q', v_outputs, p_body));
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
