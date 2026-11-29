SELECT DISTINCT ON (v.change_set_id) v.change_set_id, v.effective, v.description, v.last_modified, v.entity_tag, v.reissued_from, c.migration
FROM fby_projection_change_log_vw v
INNER JOIN fby_change_set c ON c.id = v.change_set_id
WHERE v.projection_id = $1
ORDER BY v.change_set_id;
