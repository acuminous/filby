START TRANSACTION;

CREATE FUNCTION fby_reference_date(p_effective TIMESTAMP WITH TIME ZONE) RETURNS TEXT
AS $$
  SELECT to_char(u.utc, 'FMDD FMMonth YYYY')
    || CASE WHEN u.utc::TIME = '00:00' THEN '' ELSE ' at ' || to_char(u.utc, 'HH24:MI') || CASE WHEN date_trunc('minute', u.utc) = u.utc THEN '' ELSE ':' || rtrim(rtrim(to_char(u.utc, 'SS.US'), '0'), '.') END || ' UTC' END
  FROM (SELECT p_effective AT TIME ZONE 'UTC' AS utc) u;
$$ LANGUAGE sql STABLE;

END TRANSACTION;
