SELECT name, COALESCE(MIN(given_name), name) AS declared_name, JSON_AGG(JSON_BUILD_OBJECT('value', value, 'since', since) ORDER BY position) AS values
FROM fby_enum
WHERE $1::TEXT IS NULL OR name = $1
GROUP BY name
ORDER BY name;
