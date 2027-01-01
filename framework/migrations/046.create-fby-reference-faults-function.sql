START TRANSACTION;

CREATE FUNCTION fby_reference_faults(p_change_set_ids INTEGER[], p_at_change_set_id INTEGER, p_reference_ids INTEGER[], p_named BOOLEAN, p_all BOOLEAN) RETURNS TABLE (frame_id INTEGER, entity TEXT, field TEXT, fault TEXT, unplaced_fault TEXT)
AS $$
#variable_conflict use_column
DECLARE
  v_later CONSTANT BOOLEAN := p_change_set_ids <> ARRAY[p_at_change_set_id];
  v_limit CONSTANT TEXT := CASE WHEN p_all THEN '' ELSE ' LIMIT 1' END;
  v_latest CONSTANT TEXT := 'SELECT x.fby_frame_id, x.fby_action, cs.id AS change_set_id, cs.effective AS change_set_effective%s FROM %I x INNER JOIN fby_change_set cs ON cs.id = x.fby_change_set_id WHERE (%s) = (%s) AND cs.superseded_by IS NULL AND (cs.effective, cs.id) <= ($3, $2) ORDER BY cs.effective DESC, cs.id DESC LIMIT 1';
  v_origin CONSTANT TEXT := 'COALESCE((WITH RECURSIVE issue AS ('
    'SELECT c.reissued_from AS id, 1 AS depth FROM fby_change_set c WHERE c.id = %2$s.fby_change_set_id AND c.reissued_from IS NOT NULL '
    'UNION ALL '
    'SELECT c.reissued_from, i.depth + 1 FROM issue i INNER JOIN fby_change_set c ON c.id = i.id WHERE c.reissued_from IS NOT NULL'
    ') SELECT o.fby_frame_id FROM %1$I o WHERE o.fby_change_set_id = (SELECT i.id FROM issue i ORDER BY i.depth DESC LIMIT 1) AND (%3$s) = (%4$s) ORDER BY o.fby_frame_id LIMIT 1), %2$s.fby_frame_id)';
  v_at RECORD;
  v_when TEXT;
  v_in TEXT;
  v_named RECORD;
  v_dated BOOLEAN;
  v_reference RECORD;
  v_standing TEXT;
  v_found RECORD;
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
      rf.names,
      rf.fields,
      rf.given_fields,
      rf.keys,
      rf.given_keys
    FROM fby_entity_reference r
    INNER JOIN fby_entity e ON e.id = r.entity_id
    INNER JOIN fby_entity re ON re.id = r.referenced_entity_id
    CROSS JOIN LATERAL (
      SELECT
        array_agg(rf.field ORDER BY rf.position) AS names,
        array_agg(format('%I', rf.field) ORDER BY rf.position) AS fields,
        array_agg(COALESCE(f.given_name, f.name) ORDER BY rf.position) AS given_fields,
        array_agg(format('%I', rf.referenced_field) ORDER BY rf.position) AS keys,
        array_agg(COALESCE(k.given_name, k.name) ORDER BY rf.position) AS given_keys
      FROM fby_entity_reference_field rf
      INNER JOIN fby_entity_field f ON f.entity_id = r.entity_id AND f.name = rf.field
      INNER JOIN fby_entity_field k ON k.entity_id = r.referenced_entity_id AND k.name = rf.referenced_field
      WHERE rf.reference_id = r.id
    ) rf
    WHERE (p_reference_ids IS NULL OR r.id = ANY (p_reference_ids))
      AND EXISTS (SELECT 1 FROM fby_change_set_entity ce WHERE ce.change_set_id = ANY (p_change_set_ids) AND ce.entity_id IN (r.entity_id, r.referenced_entity_id))
      AND (NOT v_later OR EXISTS (SELECT 1 FROM fby_change_set_entity ce INNER JOIN fby_change_set c ON c.id = ce.change_set_id INNER JOIN fby_change_set a ON a.effective = c.effective WHERE a.id = p_at_change_set_id AND c.superseded_by IS NULL AND ce.entity_id IN (r.entity_id, r.referenced_entity_id)))
    ORDER BY r.entity_id, r.position
  LOOP
    IF v_reference.touched THEN
      v_standing := CASE WHEN v_later THEN format(
        ' AND a.fby_frame_id = (SELECT l.fby_frame_id FROM (%s) l)',
        format(v_latest, '', v_reference.table_name, 'x.' || array_to_string(v_reference.identity, ', x.'), 'a.' || array_to_string(v_reference.identity, ', a.'))
      ) ELSE '' END;

      FOR v_found IN EXECUTE format(
        'WITH missing AS MATERIALIZED ('
        '  SELECT n.* FROM ('
        '    SELECT DISTINCT %2$s FROM %1$I a'
        '    WHERE a.fby_change_set_id = ANY ($1) AND a.fby_action <> ''DELETE'' AND %3$s'
        '  ) n'
        '  WHERE COALESCE((SELECT l.fby_action FROM (%6$s) l), ''DELETE'') = ''DELETE'''
        '), candidate AS MATERIALIZED ('
        '  SELECT a.* FROM %1$I a'
        '  WHERE EXISTS (SELECT 1 FROM missing)'
        '    AND a.fby_change_set_id = ANY ($1) AND a.fby_action <> ''DELETE'' AND (%2$s) IN (SELECT * FROM missing)'
        ') '
        'SELECT %7$s AS fby_frame_id, ARRAY[%5$s] AS values, ARRAY[%10$s] AS key, a.fby_change_set_id AS writer, (SELECT l.change_set_id FROM (%12$s) l WHERE l.change_set_effective = $3) AS breaker, EXISTS (SELECT 1 FROM %8$I x INNER JOIN fby_change_set cs ON cs.id = x.fby_change_set_id WHERE (%9$s) = (%2$s) AND cs.superseded_by IS NULL AND x.fby_action <> ''DELETE'') AS known '
        'FROM candidate a '
        'WHERE EXISTS (SELECT 1 FROM missing)%4$s '
        'ORDER BY 1%11$s',
        v_reference.table_name,
        'a.' || array_to_string(v_reference.fields, ', a.'),
        'a.' || array_to_string(v_reference.fields, ' IS NOT NULL AND a.') || ' IS NOT NULL',
        v_standing,
        'a.' || array_to_string(v_reference.fields, '::TEXT, a.') || '::TEXT',
        format(v_latest, '', v_reference.referenced_table_name, 'x.' || array_to_string(v_reference.keys, ', x.'), 'n.' || array_to_string(v_reference.fields, ', n.')),
        format(v_origin, v_reference.table_name, 'a', 'o.' || array_to_string(v_reference.identity, ', o.'), 'a.' || array_to_string(v_reference.identity, ', a.')),
        v_reference.referenced_table_name,
        'x.' || array_to_string(v_reference.keys, ', x.'),
        'a.' || array_to_string(v_reference.identity, '::TEXT, a.') || '::TEXT',
        v_limit,
        format(v_latest, '', v_reference.referenced_table_name, 'x.' || array_to_string(v_reference.keys, ', x.'), 'a.' || array_to_string(v_reference.fields, ', a.'))
      ) USING p_change_set_ids, v_at.id, v_at.effective
      LOOP
        frame_id := v_found.fby_frame_id;
        entity := v_reference.entity;

        SELECT c.id <> v_found.writer AS other, c.description INTO v_named
        FROM fby_change_set c
        WHERE c.id = CASE WHEN (SELECT w.effective FROM fby_change_set w WHERE w.id = v_found.writer) = v_at.effective THEN v_found.writer ELSE COALESCE(v_found.breaker, v_at.id) END;

        v_dated := p_named OR v_named.other;
        v_when := fby_reference_date(v_at.effective) || CASE WHEN v_dated THEN format(' (change set ''%s'')', v_named.description) ELSE '' END;
        v_in := format('In change set ''%s'' (%s), ', v_named.description, fby_reference_date(v_at.effective));

        field := v_reference.names[1];
        unplaced_fault := v_in || format('%s record %s refers to %s, but ', v_reference.entity, '''' || array_to_string(v_found.key, ''', ''') || '''', fby_reference_values(v_reference.given_fields, v_found.values)) || CASE
          WHEN v_found.known THEN format('%s record %s is not in force when it takes effect', v_reference.referenced_entity, '''' || array_to_string(v_found.values, ''', ''') || '''')
          ELSE format('no such %s record exists', v_reference.referenced_entity)
        END;
        fault := CASE
          WHEN v_found.known THEN format('%s exists, but no %s record with %s is in force on %s.', fby_reference_values(v_reference.given_fields, v_found.values), v_reference.referenced_entity, fby_reference_key(v_reference.given_keys), v_when)
          ELSE format('Unknown %s. No %s record with %s exists.', fby_reference_values(v_reference.given_fields, v_found.values), v_reference.referenced_entity, fby_reference_key(v_reference.given_keys))
        END;

        RETURN NEXT;
      END LOOP;
    END IF;

    IF v_reference.referenced_touched THEN
      v_standing := CASE WHEN v_later THEN format(
        ' AND b.fby_frame_id = (SELECT l.fby_frame_id FROM (%s) l)',
        format(v_latest, '', v_reference.referenced_table_name, 'x.' || array_to_string(v_reference.keys, ', x.'), 'b.' || array_to_string(v_reference.keys, ', b.'))
      ) ELSE '' END;

      FOR v_found IN EXECUTE format(
        'WITH deleted AS MATERIALIZED ('
        '  SELECT b.fby_frame_id, b.fby_change_set_id, %3$s FROM %2$I b'
        '  WHERE b.fby_change_set_id = ANY ($1) AND b.fby_action = ''DELETE''%4$s'
        '), candidate AS ('
        '  SELECT DISTINCT d.fby_frame_id, %5$s'
        '  FROM deleted d'
        '  INNER JOIN %1$I a ON (%6$s) = (%7$s)'
        '  WHERE EXISTS (SELECT 1 FROM deleted)'
        '), named AS ('
        '  SELECT d.fby_frame_id, count(*) AS row_count, min(l.change_set_id) FILTER (WHERE l.change_set_effective = $3) AS breaker'
        '  FROM candidate c'
        '  INNER JOIN deleted d ON d.fby_frame_id = c.fby_frame_id'
        '  CROSS JOIN LATERAL (%10$s) l'
        '  WHERE l.fby_action <> ''DELETE'' AND (%8$s) = (%7$s)'
        '  GROUP BY d.fby_frame_id'
        ') '
        'SELECT %11$s AS fby_frame_id, ARRAY[%9$s] AS values, n.row_count, n.breaker, d.fby_change_set_id AS writer '
        'FROM named n '
        'INNER JOIN deleted d ON d.fby_frame_id = n.fby_frame_id '
        'ORDER BY 1%12$s',
        v_reference.table_name,
        v_reference.referenced_table_name,
        'b.' || array_to_string(v_reference.keys, ', b.'),
        v_standing,
        'a.' || array_to_string(v_reference.identity, ', a.'),
        'a.' || array_to_string(v_reference.fields, ', a.'),
        'd.' || array_to_string(v_reference.keys, ', d.'),
        'l.' || array_to_string(v_reference.fields, ', l.'),
        'd.' || array_to_string(v_reference.keys, '::TEXT, d.') || '::TEXT',
        format(v_latest, ', x.' || array_to_string(v_reference.fields, ', x.'), v_reference.table_name, 'x.' || array_to_string(v_reference.identity, ', x.'), 'c.' || array_to_string(v_reference.identity, ', c.')),
        format(v_origin, v_reference.referenced_table_name, 'd', 'o.' || array_to_string(v_reference.keys, ', o.'), 'd.' || array_to_string(v_reference.keys, ', d.')),
        v_limit
      ) USING p_change_set_ids, v_at.id, v_at.effective
      LOOP
        frame_id := v_found.fby_frame_id;
        entity := v_reference.referenced_entity;

        SELECT c.id <> v_found.writer AS other, c.description INTO v_named
        FROM fby_change_set c
        WHERE c.id = CASE WHEN (SELECT w.effective FROM fby_change_set w WHERE w.id = v_found.writer) = v_at.effective THEN v_found.writer ELSE COALESCE(v_found.breaker, v_at.id) END;

        v_dated := p_named OR v_named.other;
        v_when := fby_reference_date(v_at.effective) || CASE WHEN v_dated THEN format(' (change set ''%s'')', v_named.description) ELSE '' END;
        v_in := format('In change set ''%s'' (%s), ', v_named.description, fby_reference_date(v_at.effective));

        field := NULL;
        unplaced_fault := v_in || format('%s record %s is deleted, but %s %s %s to it', v_reference.referenced_entity, '''' || array_to_string(v_found.values, ''', ''') || '''', v_found.row_count, v_reference.entity, CASE WHEN v_found.row_count = 1 THEN 'record still refers' ELSE 'records still refer' END);
        fault := format('%s is still referenced by %s %s %s%s.', fby_reference_values(v_reference.given_keys, v_found.values), v_found.row_count, v_reference.entity, CASE WHEN v_found.row_count = 1 THEN 'record' ELSE 'records' END, CASE WHEN v_dated THEN ' on ' || v_when ELSE '' END);

        RETURN NEXT;
      END LOOP;
    END IF;
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
