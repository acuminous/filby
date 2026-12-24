SELECT namespace, level, comment, "timestamp" AS applied, COUNT(*) OVER () AS fby_total FROM migrations ORDER BY "timestamp" DESC, namespace, level DESC;
