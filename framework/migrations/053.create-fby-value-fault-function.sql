START TRANSACTION;

CREATE FUNCTION fby_value_fault(p_field TEXT, p_value TEXT, p_listed BOOLEAN, p_verb TEXT, p_rest TEXT) RETURNS TEXT
AS $$
  SELECT format('%s ''%s'' %s %s.', p_field, p_value, CASE
    WHEN NOT p_listed THEN p_verb
    WHEN p_verb = 'is not' THEN 'has a value that is not'
    WHEN p_verb = 'is longer than' THEN 'has a value longer than'
    WHEN p_verb = 'has more than' THEN 'has a value with more than'
  END, p_rest);
$$ LANGUAGE sql IMMUTABLE;

END TRANSACTION;
