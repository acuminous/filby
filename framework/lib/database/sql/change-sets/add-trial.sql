INSERT INTO fby_change_set (id, effective, description)
SELECT last_id + 1, $1, ''
FROM fby_change_set_counter
RETURNING id;
