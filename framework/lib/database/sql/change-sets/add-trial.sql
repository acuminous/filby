INSERT INTO fby_change_set (id, effective, description)
VALUES (2147483647 - 2 * pg_backend_pid() - $3::INTEGER, $1, $2)
RETURNING id, -8388608 * (pg_backend_pid() % 256 + 1) AS first_frame_id;
