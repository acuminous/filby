START TRANSACTION;

CREATE TABLE fby_entity_reference (
  id SERIAL PRIMARY KEY,
  entity_id INTEGER REFERENCES fby_entity (id) ON DELETE CASCADE NOT NULL,
  position INTEGER NOT NULL,
  referenced_entity_id INTEGER REFERENCES fby_entity (id) NOT NULL,
  since INTEGER NOT NULL,
  CONSTRAINT uniq_fby_entity_reference_entity_id_position UNIQUE (entity_id, position)
);

END TRANSACTION;
