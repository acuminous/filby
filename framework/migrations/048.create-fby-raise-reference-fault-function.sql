START TRANSACTION;

CREATE FUNCTION fby_raise_reference_fault(p_filename TEXT, p_frame_id INTEGER, p_entity TEXT, p_fault TEXT, p_unplaced_fault TEXT) RETURNS VOID
AS $$
DECLARE
  v_location TEXT;
BEGIN
  SELECT l.prefix || l.locations[array_position(l.frame_ids, p_frame_id)] INTO v_location
  FROM fby_frame_location l
  WHERE p_frame_id = ANY (l.frame_ids);

  IF v_location IS NULL THEN
    RAISE EXCEPTION '%: %', p_filename, p_unplaced_fault USING ERRCODE = 'data_exception';
  END IF;

  RAISE EXCEPTION '%: % (%) - %',
    (SELECT cs.migration FROM fby_data_frame f INNER JOIN fby_change_set cs ON cs.id = f.change_set_id WHERE f.id = p_frame_id),
    v_location,
    p_entity,
    p_fault
    USING ERRCODE = 'data_exception';
END;
$$ LANGUAGE plpgsql;

END TRANSACTION;
