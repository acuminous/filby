SELECT name AS field, fby_missing_value_fault(entity_id, name) AS fault FROM fby_entity_field WHERE entity_id = $1 AND identity;
