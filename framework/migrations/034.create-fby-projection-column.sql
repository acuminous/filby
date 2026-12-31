START TRANSACTION;

CREATE TABLE fby_projection_column (
  projection_id INTEGER REFERENCES fby_projection (id) ON DELETE CASCADE NOT NULL,
  position INTEGER NOT NULL,
  name TEXT NOT NULL,
  type TEXT NOT NULL,
  PRIMARY KEY (projection_id, position),
  CONSTRAINT uniq_fby_projection_column_projection_id_name UNIQUE (projection_id, name)
);

END TRANSACTION;
