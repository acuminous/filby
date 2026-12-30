SELECT c.conname AS name, pg_get_expr(c.conbin, c.conrelid) AS expression, ARRAY(
  SELECT a.attname::text
  FROM unnest(c.conkey) k
  INNER JOIN pg_attribute a ON a.attrelid = c.conrelid AND a.attnum = k
  WHERE a.attname <> 'fby_action'
  ORDER BY a.attnum
) AS fields
FROM pg_constraint c
INNER JOIN fby_entity e ON c.conrelid = to_regclass(quote_ident(e.table_name))
WHERE e.id = $1 AND c.contype = 'c'
ORDER BY c.conname;
