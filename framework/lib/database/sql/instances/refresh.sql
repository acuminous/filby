INSERT INTO fby_instance (id, version, started) VALUES ($1, $2, COALESCE($3, now()))
ON CONFLICT (id) DO UPDATE SET refreshed = now()
RETURNING started;
