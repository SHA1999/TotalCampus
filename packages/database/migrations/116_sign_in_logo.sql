-- The logo on the sign-in page. It is read before anyone has signed in, so it answers about one school:
-- the one that was named, or else the only open school of this server. It never lists schools.
CREATE FUNCTION campus.sign_in_logo(wanted text)
RETURNS TABLE(school_id text, id uuid, object_key text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT l.school_id, l.id, l.object_key FROM campus.school_logos l
 WHERE wanted IS DISTINCT FROM 'platform' AND l.school_id=coalesce(
  (SELECT s.id FROM campus.schools s WHERE s.id=wanted),
  (SELECT min(s.id) FROM campus.schools s WHERE s.id<>'platform' AND NOT campus.school_paused(s.id)
   HAVING count(*)=1))
$$;
REVOKE ALL ON FUNCTION campus.sign_in_logo(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.sign_in_logo(text) TO campus_api;
