START TRANSACTION;

CREATE FUNCTION fby_valid_kind(p_type OID, p_declared TEXT) RETURNS TEXT
AS $$
  SELECT CASE
    WHEN p_type IN ('int2'::regtype, 'int4'::regtype, 'int8'::regtype) THEN 'a valid whole number'
    WHEN p_type IN ('numeric'::regtype, 'float4'::regtype, 'float8'::regtype) THEN 'a valid number'
    WHEN p_type = 'date'::regtype THEN 'a valid date'
    WHEN p_type IN ('timestamp'::regtype, 'timestamptz'::regtype) THEN 'a valid date and time'
    WHEN p_type IN ('time'::regtype, 'timetz'::regtype) THEN 'a valid time'
    WHEN p_type = 'bool'::regtype THEN 'true or false'
    WHEN p_type IN ('json'::regtype, 'jsonb'::regtype) THEN 'valid JSON'
    WHEN EXISTS (SELECT 1 FROM pg_enum e WHERE e.enumtypid = p_type) THEN 'one of ' || (SELECT string_agg(e.enumlabel, ', ' ORDER BY e.enumsortorder) FROM pg_enum e WHERE e.enumtypid = p_type)
    ELSE 'a valid ' || p_declared
  END;
$$ LANGUAGE sql STABLE;

END TRANSACTION;
