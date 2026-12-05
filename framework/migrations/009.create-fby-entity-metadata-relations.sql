START TRANSACTION;

ALTER TABLE fby_entity ADD COLUMN table_name TEXT;
ALTER TABLE fby_entity ADD COLUMN aggregate_function TEXT;

CREATE TABLE fby_entity_field (
  entity_id INTEGER REFERENCES fby_entity (id) ON DELETE CASCADE NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  given_name TEXT,
  type TEXT NOT NULL,
  json TEXT,
  identity BOOLEAN NOT NULL,
  since INTEGER,
  nullable BOOLEAN NOT NULL,
  PRIMARY KEY (entity_id, position),
  CONSTRAINT uniq_fby_entity_field_entity_id_name UNIQUE (entity_id, name),
  CONSTRAINT chk_fby_entity_field_json CHECK (json IN ('string', 'number'))
);

CREATE TABLE fby_entity_check (
  entity_id INTEGER REFERENCES fby_entity (id) ON DELETE CASCADE NOT NULL,
  name TEXT NOT NULL,
  expression TEXT NOT NULL,
  PRIMARY KEY (entity_id, name)
);

CREATE TABLE fby_enum (
  name TEXT NOT NULL,
  given_name TEXT,
  position INTEGER NOT NULL,
  value TEXT NOT NULL,
  since INTEGER,
  PRIMARY KEY (name, position),
  CONSTRAINT uniq_fby_enum_name_value UNIQUE (name, value)
);

END TRANSACTION;
