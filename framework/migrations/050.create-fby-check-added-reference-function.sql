START TRANSACTION;

CREATE FUNCTION fby_check_added_reference(p_filename TEXT, p_entity_id INTEGER) RETURNS VOID
AS $$
DECLARE
  v_reference RECORD;
  v_change_set RECORD;
BEGIN
  SELECT r.id, r.entity_id, r.referenced_entity_id INTO v_reference
  FROM fby_entity_reference r
  WHERE r.entity_id = p_entity_id
  ORDER BY r.position DESC
  LIMIT 1;

  FOR v_change_set IN
    SELECT cs.id
    FROM fby_change_set cs
    WHERE cs.superseded_by IS NULL
      AND EXISTS (
        SELECT 1
        FROM fby_change_set_entity ce
        WHERE ce.change_set_id = cs.id
          AND ce.entity_id IN (v_reference.entity_id, v_reference.referenced_entity_id)
      )
    ORDER BY cs.effective, cs.id
  LOOP
    PERFORM fby_check_references(ARRAY[v_change_set.id], v_change_set.id, p_filename, v_reference.id);
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
