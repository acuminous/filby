START TRANSACTION;

CREATE FUNCTION fby_drop_entity_reference(p_filename TEXT, p_entity_id INTEGER, p_referenced_name TEXT, p_referenced_version INTEGER, p_fields TEXT[], p_given_fields TEXT[], p_key_fields TEXT[]) RETURNS VOID
AS $$
DECLARE
  v_entity TEXT;
BEGIN
  DELETE FROM fby_entity_reference r
  USING fby_entity e
  WHERE r.entity_id = p_entity_id
    AND e.id = r.referenced_entity_id
    AND e.name = p_referenced_name
    AND e.version = p_referenced_version
    AND (SELECT array_agg(ARRAY[rf.field, rf.referenced_field] ORDER BY rf.field) FROM fby_entity_reference_field rf WHERE rf.reference_id = r.id) = (SELECT array_agg(ARRAY[o.field, o.key_field] ORDER BY o.field) FROM unnest(p_fields, p_key_fields) AS o (field, key_field));

  IF NOT FOUND THEN
    SELECT name || ' v' || version INTO v_entity
    FROM fby_entity
    WHERE id = p_entity_id;

    RAISE EXCEPTION '%: Entity ''%'' has no reference to entity ''% v%'' on ''%''', p_filename, v_entity, p_referenced_name, p_referenced_version, array_to_string(p_given_fields, ''', ''');
  END IF;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
