SELECT id AS change_set_id, effective, description, last_modified, entity_tag, reissued_from
FROM fby_change_set
WHERE superseded_by IS NULL AND effective <= coalesce($1::timestamptz, now())
ORDER BY effective DESC, id DESC
LIMIT 1;
