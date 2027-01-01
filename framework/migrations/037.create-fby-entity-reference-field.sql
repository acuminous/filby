START TRANSACTION;

CREATE TABLE fby_entity_reference_field (
  reference_id INTEGER REFERENCES fby_entity_reference (id) ON DELETE CASCADE NOT NULL,
  position INTEGER NOT NULL,
  field TEXT NOT NULL,
  referenced_field TEXT NOT NULL,
  PRIMARY KEY (reference_id, position),
  CONSTRAINT uniq_fby_entity_reference_field_reference_id_field UNIQUE (reference_id, field),
  CONSTRAINT uniq_fby_entity_reference_field_reference_id_referenced_field UNIQUE (reference_id, referenced_field)
);

END TRANSACTION;
