START TRANSACTION;

CREATE FUNCTION fby_missing_value_fault(p_entity_id INTEGER, p_field TEXT) RETURNS TEXT
AS $$
  SELECT COALESCE(f.given_name, f.name) || ' needs a value.'
  FROM fby_entity_field f
  WHERE f.entity_id = p_entity_id
    AND f.name = p_field;
$$ LANGUAGE sql STABLE;

END TRANSACTION;
