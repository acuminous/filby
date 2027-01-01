SELECT EXISTS (SELECT 1 FROM fby_entity_reference WHERE $1 IN (entity_id, referenced_entity_id)) AS referenced;
