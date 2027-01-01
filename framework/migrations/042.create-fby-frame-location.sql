START TRANSACTION;

CREATE TABLE fby_frame_location (
  change_set_id INTEGER REFERENCES fby_change_set (id) ON DELETE CASCADE NOT NULL,
  prefix TEXT NOT NULL,
  frame_ids INTEGER[] NOT NULL,
  locations INTEGER[] NOT NULL
);

END TRANSACTION;
