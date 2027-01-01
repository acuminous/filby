START TRANSACTION;

CREATE FUNCTION fby_reference_key(p_fields TEXT[]) RETURNS TEXT
AS $$
  SELECT CASE WHEN cardinality(p_fields) = 1 THEN 'this ' || lower(p_fields[1]) ELSE 'these values' END;
$$ LANGUAGE sql IMMUTABLE;

END TRANSACTION;
