START TRANSACTION;

CREATE FUNCTION fby_check_added_reference(p_filename TEXT, p_reference_id INTEGER) RETURNS VOID
AS $$
DECLARE
  v_in_force RECORD;
  v_later RECORD;
BEGIN
  SELECT cs.id, cs.effective INTO v_in_force
  FROM fby_change_set cs
  WHERE cs.superseded_by IS NULL
    AND cs.effective <= now()
  ORDER BY cs.effective DESC, cs.id DESC
  LIMIT 1;

  IF FOUND THEN
    PERFORM fby_check_references(NULL, v_in_force.id, p_filename, p_reference_id);
  END IF;

  FOR v_later IN
    SELECT cs.id
    FROM fby_change_set cs
    WHERE cs.superseded_by IS NULL
      AND (v_in_force.id IS NULL OR (cs.effective, cs.id) > (v_in_force.effective, v_in_force.id))
      AND EXISTS (
        SELECT 1
        FROM fby_change_set_entity ce
        INNER JOIN fby_entity_reference r ON ce.entity_id IN (r.entity_id, r.referenced_entity_id)
        WHERE ce.change_set_id = cs.id
          AND r.id = p_reference_id
      )
    ORDER BY cs.effective, cs.id
  LOOP
    PERFORM fby_check_references(ARRAY[v_later.id], v_later.id, p_filename, p_reference_id);
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
