START TRANSACTION;

CREATE INDEX fby_entity_reference_referenced_entity_id_idx ON fby_entity_reference (referenced_entity_id);

END TRANSACTION;
