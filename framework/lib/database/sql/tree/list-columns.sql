SELECT projection_id, name, type FROM fby_projection_column WHERE $1::INTEGER IS NULL OR projection_id = $1 ORDER BY projection_id, position;
