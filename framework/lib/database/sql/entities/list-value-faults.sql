SELECT row_number, field, fault, kind
FROM fby_check_values($1, $2) WITH ORDINALITY c (row_number, field, value, fault, kind, position)
ORDER BY row_number, position;
