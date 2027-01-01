INSERT INTO fby_change_set (id, effective, description)
VALUES (2147483647 - pg_backend_pid(), $1, '')
RETURNING id;
