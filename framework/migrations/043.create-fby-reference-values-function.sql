START TRANSACTION;

CREATE FUNCTION fby_reference_values(p_fields TEXT[], p_values TEXT[]) RETURNS TEXT
AS $$
  SELECT string_agg(format('%s ''%s''', o.field, o.value), CASE WHEN o.position = 2 THEN ' with ' ELSE ' and ' END ORDER BY o.position)
  FROM unnest(p_fields, p_values) WITH ORDINALITY AS o (field, value, position);
$$ LANGUAGE sql IMMUTABLE;

END TRANSACTION;
