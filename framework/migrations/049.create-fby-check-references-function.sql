START TRANSACTION;

CREATE FUNCTION fby_check_references(p_change_set_ids INTEGER[], p_at_change_set_id INTEGER, p_filename TEXT DEFAULT NULL, p_reference_id INTEGER DEFAULT NULL) RETURNS VOID
AS $$
DECLARE
  v_fault RECORD;
BEGIN
  SELECT f.frame_id, f.entity, f.fault, f.unplaced_fault INTO v_fault
  FROM fby_reference_faults(p_change_set_ids, p_at_change_set_id, p_reference_id, p_reference_id IS NOT NULL OR p_at_change_set_id <> ALL (p_change_set_ids), FALSE) WITH ORDINALITY AS f (frame_id, entity, field, fault, unplaced_fault, position)
  ORDER BY f.frame_id, f.position
  LIMIT 1;

  IF FOUND THEN
    PERFORM fby_raise_reference_fault(p_filename, v_fault.frame_id, v_fault.entity, v_fault.fault, v_fault.unplaced_fault);
  END IF;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
