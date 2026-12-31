SELECT fby_fail_notification($1, now() + $2 * INTERVAL '1 millisecond', $3);
