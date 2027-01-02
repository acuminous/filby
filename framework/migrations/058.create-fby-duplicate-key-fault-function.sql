START TRANSACTION;

CREATE FUNCTION fby_duplicate_key_fault(p_entity_id INTEGER, p_data JSON) RETURNS TEXT
AS $$
  SELECT fby_reference_values(array_agg(COALESCE(f.given_name, f.name) ORDER BY f.position), array_agg(p_data->>f.name ORDER BY f.position)) || ' is in more than one row of this change set.'
  FROM fby_entity_field f
  WHERE f.entity_id = p_entity_id
    AND f.identity;
$$ LANGUAGE sql STABLE;

END TRANSACTION;
