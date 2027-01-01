START TRANSACTION;

CREATE FUNCTION fby_check_added_references(p_filename TEXT, p_entity_id INTEGER, p_count INTEGER) RETURNS VOID
AS $$
DECLARE
  v_reference_ids INTEGER[];
  v_entity_ids INTEGER[];
  v_date RECORD;
BEGIN
  SELECT array_agg(r.id), array_agg(r.referenced_entity_id) || p_entity_id INTO v_reference_ids, v_entity_ids
  FROM (
    SELECT id, referenced_entity_id
    FROM fby_entity_reference
    WHERE entity_id = p_entity_id
    ORDER BY position DESC
    LIMIT p_count
  ) r;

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
          AND ce.entity_id = ANY (v_entity_ids)
      )
    GROUP BY cs.effective
    ORDER BY cs.effective
  LOOP
    PERFORM fby_check_references(v_date.change_set_ids, v_date.last_id, p_filename, v_reference_ids);
  END LOOP;
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
