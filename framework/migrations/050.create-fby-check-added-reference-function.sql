START TRANSACTION;

CREATE FUNCTION fby_check_added_reference(p_filename TEXT, p_entity_id INTEGER) RETURNS VOID
AS $$
DECLARE
  v_reference RECORD;
  v_date RECORD;
BEGIN
  SELECT r.id, r.entity_id, r.referenced_entity_id INTO v_reference
  FROM fby_entity_reference r
  WHERE r.entity_id = p_entity_id
  ORDER BY r.position DESC
  LIMIT 1;

  FOR v_date IN
    SELECT
      array_agg(cs.id ORDER BY cs.id) AS change_set_ids,
      (SELECT max(l.id) FROM fby_change_set l WHERE l.superseded_by IS NULL AND l.effective = cs.effective) AS last_id
    FROM fby_change_set cs
    WHERE cs.superseded_by IS NULL
      AND EXISTS (
        SELECT 1
        FROM fby_change_set_entity ce
        WHERE ce.change_set_id = cs.id
          AND ce.entity_id IN (v_reference.entity_id, v_reference.referenced_entity_id)
      )
    GROUP BY cs.effective
    ORDER BY cs.effective
  LOOP
    PERFORM fby_check_references(v_date.change_set_ids, v_date.last_id, p_filename, v_reference.id);
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
