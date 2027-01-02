SELECT (p.value->>'row')::INTEGER AS row, f.field, f.fault, f.check_name
FROM json_array_elements($2::JSON) WITH ORDINALITY p
CROSS JOIN LATERAL fby_constraint_fault($1, p.value->>'constraint', $3::JSON->(p.value->>'row')::INTEGER) f
ORDER BY p.ordinality;
