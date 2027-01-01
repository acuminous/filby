SELECT f.frame_id, f.field, f.fault
FROM (
  SELECT $1::INTEGER AS id, 0 AS position
  UNION ALL
  SELECT cs.id, row_number() OVER (ORDER BY cs.effective, cs.id)
  FROM fby_change_set cs
  WHERE cs.superseded_by IS NULL
    AND cs.effective > $2::TIMESTAMP WITH TIME ZONE
    AND NOT EXISTS (SELECT 1 FROM fby_change_set n WHERE n.superseded_by IS NULL AND n.effective = cs.effective AND n.id > cs.id)
) l
CROSS JOIN LATERAL fby_reference_faults(ARRAY[$1::INTEGER], l.id, NULL, $3::BOOLEAN OR l.id <> $1::INTEGER, TRUE) WITH ORDINALITY AS f (frame_id, entity, field, fault, unplaced_fault, position)
ORDER BY l.position, f.frame_id, f.position;
