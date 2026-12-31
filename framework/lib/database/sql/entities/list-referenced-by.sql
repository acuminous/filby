SELECT e.name, e.version, array_agg(rf.field ORDER BY rf.position) AS fields, array_agg(rf.referenced_field ORDER BY rf.position) AS keys
FROM fby_entity_reference r
INNER JOIN fby_entity e ON e.id = r.entity_id
INNER JOIN fby_entity_reference_field rf ON rf.reference_id = r.id
WHERE r.referenced_entity_id = $1
GROUP BY r.id, e.name, e.version
ORDER BY e.name, e.version, r.position;
