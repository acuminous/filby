SELECT f.name, f.json FROM fby_entity_field f INNER JOIN fby_entity e ON e.id = f.entity_id WHERE e.aggregate_function = $1 AND (f.since IS NULL OR f.since <= $2) ORDER BY f.position;
