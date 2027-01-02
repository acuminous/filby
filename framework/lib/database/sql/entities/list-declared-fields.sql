SELECT name, COALESCE(given_name, name) AS declared_name, type, json, identity AS key, nullable, since FROM fby_entity_field WHERE entity_id = $1 ORDER BY position;
