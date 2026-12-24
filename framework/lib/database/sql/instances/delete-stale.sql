DELETE FROM fby_instance WHERE id IN (SELECT id FROM fby_instance WHERE refreshed < now() - $1::INTERVAL FOR UPDATE SKIP LOCKED) RETURNING id, version, started, refreshed;
