START TRANSACTION;

CREATE FUNCTION fby_json_fields(p_entity_id INTEGER) RETURNS TEXT[]
AS $$
  SELECT array_agg(f.name)
  FROM fby_entity_field f
  WHERE f.entity_id = p_entity_id
    AND upper(f.type) IN ('JSON', 'JSONB');
$$ LANGUAGE sql STABLE;

CREATE FUNCTION fby_parse_json_cells(p_data JSON, p_fields TEXT[]) RETURNS JSON
AS $$
  SELECT CASE WHEN p_fields IS NULL THEN p_data ELSE (
    SELECT COALESCE(json_object_agg(e.key, CASE WHEN e.key = ANY (p_fields) AND json_typeof(e.value) = 'string' THEN (e.value #>> '{}')::json ELSE e.value END), '{}'::json)
    FROM json_each(p_data) e
  ) END;
$$ LANGUAGE sql IMMUTABLE;

END TRANSACTION;
