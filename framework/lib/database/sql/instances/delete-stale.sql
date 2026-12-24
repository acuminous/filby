DELETE FROM fby_instance WHERE refreshed < now() - $1::INTERVAL;
