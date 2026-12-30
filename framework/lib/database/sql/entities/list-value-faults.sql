SELECT c.row_number, f.name AS field, c.value, c.fault
FROM fby_check_values($1, $2) WITH ORDINALITY c (row_number, field, value, fault, position)
INNER JOIN fby_entity_field f ON f.entity_id = $1 AND COALESCE(f.given_name, f.name) = c.field
ORDER BY c.row_number, c.position;
