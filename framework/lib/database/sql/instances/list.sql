SELECT id, version, started, refreshed FROM fby_instance WHERE refreshed >= now() - $1::INTERVAL ORDER BY started, id;
