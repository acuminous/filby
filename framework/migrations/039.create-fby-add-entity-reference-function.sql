START TRANSACTION;

CREATE FUNCTION fby_add_entity_reference(p_filename TEXT, p_entity_id INTEGER, p_referenced_name TEXT, p_referenced_version INTEGER, p_fields TEXT[], p_given_fields TEXT[], p_key_fields TEXT[], p_given_key_fields TEXT[]) RETURNS INTEGER
AS $$
DECLARE
  v_entity RECORD;
  v_referenced RECORD;
  v_key TEXT[];
  v_given_key TEXT[];
  v_key_fields TEXT[];
  v_fault RECORD;
  v_reference_id INTEGER;
BEGIN
  SELECT name || ' v' || version AS key, table_name INTO v_entity
  FROM fby_entity
  WHERE id = p_entity_id;

  SELECT id, name || ' v' || version AS key, table_name INTO v_referenced
  FROM fby_entity
  WHERE name = p_referenced_name
    AND version = p_referenced_version;

  IF v_referenced.id IS NULL THEN
    RAISE EXCEPTION '%: Entity ''%'' references a non existent entity ''% v%''%', p_filename, v_entity.key, p_referenced_name, p_referenced_version, fby_entity_hint(p_referenced_name, p_referenced_version);
  END IF;

  SELECT array_agg(name ORDER BY position), array_agg(COALESCE(given_name, name) ORDER BY position) INTO v_key, v_given_key
  FROM fby_entity_field
  WHERE entity_id = v_referenced.id
    AND identity;

  IF p_key_fields IS NULL AND cardinality(v_key) > 1 THEN
    RAISE EXCEPTION '%: Entity ''%'' field ''%'' cannot reference entity ''%'' because its key has more than one field (''%''). Declare the reference with ''on'', naming each field of the key', p_filename, v_entity.key, p_given_fields[1], v_referenced.key, array_to_string(v_given_key, ''', ''');
  END IF;

  v_key_fields := COALESCE(p_key_fields, v_key);

  SELECT o.given_field, o.given_key_field INTO v_fault
  FROM unnest(p_given_fields, p_key_fields, p_given_key_fields) WITH ORDINALITY AS o (given_field, key_field, given_key_field, position)
  WHERE o.key_field <> ALL (v_key)
  ORDER BY o.position
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION '%: Entity ''%'' reference to entity ''%'' maps field ''%'' to ''%'', which is not a field of its key (''%'')', p_filename, v_entity.key, v_referenced.key, v_fault.given_field, v_fault.given_key_field, array_to_string(v_given_key, ''', ''');
  END IF;

  SELECT k.given INTO v_fault
  FROM unnest(v_key, v_given_key) WITH ORDINALITY AS k (name, given, position)
  WHERE k.name <> ALL (v_key_fields)
  ORDER BY k.position
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION '%: Entity ''%'' reference to entity ''%'' does not map a field to ''%'', which is a field of its key', p_filename, v_entity.key, v_referenced.key, v_fault.given;
  END IF;

  SELECT o.given_field INTO v_fault
  FROM unnest(p_fields, p_given_fields) WITH ORDINALITY AS o (field, given_field, position)
  WHERE NOT EXISTS (SELECT 1 FROM fby_entity_field f WHERE f.entity_id = p_entity_id AND f.name = o.field)
  ORDER BY o.position
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION '%: Entity ''%'' reference to entity ''%'' names field ''%'', which the entity does not have', p_filename, v_entity.key, v_referenced.key, v_fault.given_field;
  END IF;

  SELECT o.given_field, f.type AS field_type, COALESCE(k.given_name, k.name) AS given_key_field, k.type AS key_field_type INTO v_fault
  FROM unnest(p_fields, p_given_fields, v_key_fields) WITH ORDINALITY AS o (field, given_field, key_field, position)
  INNER JOIN fby_entity_field f ON f.entity_id = p_entity_id AND f.name = o.field
  INNER JOIN fby_entity_field k ON k.entity_id = v_referenced.id AND k.name = o.key_field
  INNER JOIN pg_attribute fa ON fa.attrelid = to_regclass(format('%I', v_entity.table_name)) AND fa.attname = o.field::name
  INNER JOIN pg_attribute ka ON ka.attrelid = to_regclass(format('%I', v_referenced.table_name)) AND ka.attname = o.key_field::name
  WHERE fa.atttypid <> ka.atttypid
  ORDER BY o.position
  LIMIT 1;

  IF FOUND THEN
    RAISE EXCEPTION '%: Entity ''%'' field ''%'' is %, but it references field ''%'' of entity ''%'', which is %', p_filename, v_entity.key, v_fault.given_field, v_fault.field_type, v_fault.given_key_field, v_referenced.key, v_fault.key_field_type;
  END IF;

  IF EXISTS (
    SELECT 1
    FROM fby_entity_reference r
    WHERE r.entity_id = p_entity_id
      AND r.referenced_entity_id = v_referenced.id
      AND (SELECT array_agg(rf.field ORDER BY rf.referenced_field) FROM fby_entity_reference_field rf WHERE rf.reference_id = r.id) = (SELECT array_agg(o.field ORDER BY o.key_field) FROM unnest(p_fields, v_key_fields) AS o (field, key_field))
  ) THEN
    RAISE EXCEPTION '%: Entity ''%'' already references entity ''%'' on ''%''', p_filename, v_entity.key, v_referenced.key, array_to_string(p_given_fields, ''', ''');
  END IF;

  INSERT INTO fby_entity_reference (entity_id, position, referenced_entity_id, since)
  SELECT p_entity_id, COALESCE(max(position), 0) + 1, v_referenced.id, (SELECT last_id + 1 FROM fby_change_set_counter)
  FROM fby_entity_reference
  WHERE entity_id = p_entity_id
  RETURNING id INTO v_reference_id;

  INSERT INTO fby_entity_reference_field (reference_id, position, field, referenced_field)
  SELECT v_reference_id, row_number() OVER (ORDER BY k.position), o.field, o.key_field
  FROM unnest(p_fields, v_key_fields) AS o (field, key_field)
  INNER JOIN fby_entity_field k ON k.entity_id = v_referenced.id AND k.name = o.key_field;

  RETURN v_reference_id;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
