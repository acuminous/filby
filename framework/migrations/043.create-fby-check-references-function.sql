START TRANSACTION;

CREATE FUNCTION fby_check_references(p_change_set_ids INTEGER[], p_at_change_set_id INTEGER) RETURNS VOID
AS $$
DECLARE
  v_later CONSTANT BOOLEAN := p_at_change_set_id <> ALL (p_change_set_ids);
  v_latest CONSTANT TEXT := 'SELECT x.fby_frame_id, x.fby_action%s FROM %I x INNER JOIN fby_change_set cs ON cs.id = x.fby_change_set_id WHERE (%s) = (%s) AND cs.superseded_by IS NULL AND cs.id <= $2 AND cs.effective <= $3 ORDER BY cs.effective DESC, cs.id DESC LIMIT 1';
  v_at RECORD;
  v_reference RECORD;
  v_standing TEXT;
  v_found RECORD;
  v_fault RECORD;
  v_fault_frame_id INTEGER;
  v_frame RECORD;
  v_frame_id INTEGER;
  v_location TEXT;
BEGIN
  SELECT id, effective, description INTO v_at
  FROM fby_change_set
  WHERE id = p_at_change_set_id;

  FOR v_reference IN
    SELECT
      e.table_name,
      e.name || ' v' || e.version AS entity,
      re.table_name AS referenced_table_name,
      re.name || ' v' || re.version AS referenced_entity,
      EXISTS (SELECT 1 FROM fby_change_set_entity ce WHERE ce.change_set_id = ANY (p_change_set_ids) AND ce.entity_id = r.entity_id) AS touched,
      EXISTS (SELECT 1 FROM fby_change_set_entity ce WHERE ce.change_set_id = ANY (p_change_set_ids) AND ce.entity_id = r.referenced_entity_id) AS referenced_touched,
      (SELECT array_agg(format('%I', f.name) ORDER BY f.position) FROM fby_entity_field f WHERE f.entity_id = r.entity_id AND f.identity) AS identity,
      rf.fields,
      rf.given_fields,
      rf.keys,
      rf.given_keys
    FROM fby_entity_reference r
    INNER JOIN fby_entity e ON e.id = r.entity_id
    INNER JOIN fby_entity re ON re.id = r.referenced_entity_id
    CROSS JOIN LATERAL (
      SELECT
        array_agg(format('%I', rf.field) ORDER BY rf.position) AS fields,
        array_agg(COALESCE(f.given_name, f.name) ORDER BY rf.position) AS given_fields,
        array_agg(format('%I', rf.referenced_field) ORDER BY rf.position) AS keys,
        array_agg(COALESCE(k.given_name, k.name) ORDER BY rf.position) AS given_keys
      FROM fby_entity_reference_field rf
      INNER JOIN fby_entity_field f ON f.entity_id = r.entity_id AND f.name = rf.field
      INNER JOIN fby_entity_field k ON k.entity_id = r.referenced_entity_id AND k.name = rf.referenced_field
      WHERE rf.reference_id = r.id
    ) rf
    WHERE EXISTS (SELECT 1 FROM fby_change_set_entity ce WHERE ce.change_set_id = ANY (p_change_set_ids) AND ce.entity_id IN (r.entity_id, r.referenced_entity_id))
      AND (NOT v_later OR EXISTS (SELECT 1 FROM fby_change_set_entity ce WHERE ce.change_set_id = p_at_change_set_id AND ce.entity_id IN (r.entity_id, r.referenced_entity_id)))
    ORDER BY r.entity_id, r.position
  LOOP
    IF v_reference.touched THEN
      v_standing := CASE WHEN v_later THEN format(
        ' AND a.fby_frame_id = (SELECT l.fby_frame_id FROM (%s) l)',
        format(v_latest, '', v_reference.table_name, 'x.' || array_to_string(v_reference.identity, ', x.'), 'a.' || array_to_string(v_reference.identity, ', a.'))
      ) ELSE '' END;

      EXECUTE format(
        'WITH missing AS MATERIALIZED ('
        '  SELECT n.* FROM ('
        '    SELECT DISTINCT %2$s FROM %1$I a'
        '    WHERE a.fby_change_set_id = ANY ($1) AND a.fby_action <> ''DELETE'' AND %3$s%4$s'
        '  ) n'
        '  WHERE COALESCE((SELECT l.fby_action FROM (%6$s) l), ''DELETE'') = ''DELETE'''
        ') '
        'SELECT a.fby_frame_id, ARRAY[%5$s] AS values '
        'FROM %1$I a '
        'WHERE EXISTS (SELECT 1 FROM missing)'
        '  AND a.fby_change_set_id = ANY ($1) AND a.fby_action <> ''DELETE'' AND (%2$s) IN (SELECT * FROM missing)%4$s '
        'ORDER BY a.fby_frame_id LIMIT 1',
        v_reference.table_name,
        'a.' || array_to_string(v_reference.fields, ', a.'),
        'a.' || array_to_string(v_reference.fields, ' IS NOT NULL AND a.') || ' IS NOT NULL',
        v_standing,
        'a.' || array_to_string(v_reference.fields, '::TEXT, a.') || '::TEXT',
        format(v_latest, '', v_reference.referenced_table_name, 'x.' || array_to_string(v_reference.keys, ', x.'), 'n.' || array_to_string(v_reference.fields, ', n.'))
      ) INTO v_found USING p_change_set_ids, v_at.id, v_at.effective;

      IF v_found.fby_frame_id IS NOT NULL AND (v_fault_frame_id IS NULL OR v_found.fby_frame_id < v_fault_frame_id) THEN
        SELECT
          v_found.fby_frame_id AS frame_id,
          v_reference.table_name AS table_name,
          v_reference.identity AS identity,
          v_reference.entity AS entity,
          v_reference.given_fields AS fields,
          v_found.values AS values,
          format('refers to no row of entity ''%s'' in force', v_reference.referenced_entity) AS fault
        INTO v_fault;

        v_fault_frame_id := v_found.fby_frame_id;
      END IF;
    END IF;

    IF v_reference.referenced_touched THEN
      v_standing := CASE WHEN v_later THEN format(
        ' AND b.fby_frame_id = (SELECT l.fby_frame_id FROM (%s) l)',
        format(v_latest, '', v_reference.referenced_table_name, 'x.' || array_to_string(v_reference.keys, ', x.'), 'b.' || array_to_string(v_reference.keys, ', b.'))
      ) ELSE '' END;

      EXECUTE format(
        'WITH deleted AS MATERIALIZED ('
        '  SELECT b.fby_frame_id, %3$s FROM %2$I b'
        '  WHERE b.fby_change_set_id = ANY ($1) AND b.fby_action = ''DELETE''%4$s'
        '), candidate AS ('
        '  SELECT DISTINCT d.fby_frame_id, %5$s'
        '  FROM deleted d'
        '  INNER JOIN %1$I a ON (%6$s) = (%7$s)'
        '  WHERE EXISTS (SELECT 1 FROM deleted)'
        '), named AS ('
        '  SELECT d.fby_frame_id, count(*) AS row_count'
        '  FROM candidate c'
        '  INNER JOIN deleted d ON d.fby_frame_id = c.fby_frame_id'
        '  CROSS JOIN LATERAL (%10$s) l'
        '  WHERE l.fby_action <> ''DELETE'' AND (%8$s) = (%7$s)'
        '  GROUP BY d.fby_frame_id'
        ') '
        'SELECT d.fby_frame_id, ARRAY[%9$s] AS values, n.row_count '
        'FROM named n '
        'INNER JOIN deleted d ON d.fby_frame_id = n.fby_frame_id '
        'ORDER BY d.fby_frame_id LIMIT 1',
        v_reference.table_name,
        v_reference.referenced_table_name,
        'b.' || array_to_string(v_reference.keys, ', b.'),
        v_standing,
        'a.' || array_to_string(v_reference.identity, ', a.'),
        'a.' || array_to_string(v_reference.fields, ', a.'),
        'd.' || array_to_string(v_reference.keys, ', d.'),
        'l.' || array_to_string(v_reference.fields, ', l.'),
        'd.' || array_to_string(v_reference.keys, '::TEXT, d.') || '::TEXT',
        format(v_latest, ', x.' || array_to_string(v_reference.fields, ', x.'), v_reference.table_name, 'x.' || array_to_string(v_reference.identity, ', x.'), 'c.' || array_to_string(v_reference.identity, ', c.'))
      ) INTO v_found USING p_change_set_ids, v_at.id, v_at.effective;

      IF v_found.fby_frame_id IS NOT NULL AND (v_fault_frame_id IS NULL OR v_found.fby_frame_id < v_fault_frame_id) THEN
        SELECT
          v_found.fby_frame_id AS frame_id,
          v_reference.referenced_table_name AS table_name,
          v_reference.keys AS identity,
          v_reference.referenced_entity AS entity,
          v_reference.given_keys AS fields,
          v_found.values AS values,
          format('is still referred to by %s %s of entity ''%s''', v_found.row_count, CASE WHEN v_found.row_count = 1 THEN 'row' ELSE 'rows' END, v_reference.entity) AS fault
        INTO v_fault;

        v_fault_frame_id := v_found.fby_frame_id;
      END IF;
    END IF;
  END LOOP;

  IF v_fault_frame_id IS NULL THEN
    RETURN;
  END IF;

  SELECT cs.migration, cs.reissued_from INTO v_frame
  FROM fby_data_frame f
  INNER JOIN fby_change_set cs ON cs.id = f.change_set_id
  WHERE f.id = v_fault.frame_id;

  v_frame_id := v_fault.frame_id;

  IF v_frame.reissued_from IS NOT NULL THEN
    EXECUTE format(
      'SELECT o.fby_frame_id FROM %1$I n INNER JOIN %1$I o ON (%2$s) = (%3$s) WHERE n.fby_frame_id = $1 AND o.fby_change_set_id = $2',
      v_fault.table_name, 'o.' || array_to_string(v_fault.identity, ', o.'), 'n.' || array_to_string(v_fault.identity, ', n.')
    ) INTO v_frame_id USING v_fault.frame_id, v_frame.reissued_from;
  END IF;

  SELECT l.prefix || l.locations[array_position(l.frame_ids, v_frame_id)] INTO v_location
  FROM fby_frame_location l
  WHERE v_frame_id = ANY (l.frame_ids);

  RAISE EXCEPTION '%: % - Value ''%'' for field ''%'' of entity ''%''% %',
    v_frame.migration,
    v_location,
    v_fault.values[1],
    v_fault.fields[1],
    v_fault.entity,
    (SELECT COALESCE(' with ' || string_agg(format('%s ''%s''', o.field, o.value), ' and ' ORDER BY o.position), '') FROM unnest(v_fault.fields, v_fault.values) WITH ORDINALITY AS o (field, value, position) WHERE o.position > 1),
    v_fault.fault || CASE WHEN v_later THEN format(' at the later change set ''%s''', v_at.description) ELSE '' END
    USING ERRCODE = 'data_exception';
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
