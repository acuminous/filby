SELECT max(id) AS change_set_id FROM fby_change_set WHERE id < $1 AND superseded_by IS NULL;
