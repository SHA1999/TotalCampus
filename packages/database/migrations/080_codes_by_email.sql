-- One-time codes also go by email. A person asking for a code cannot read the connector switches or
-- their guardian record, so this returns only the email of the sign-in in context and the names of
-- the connectors the school turned off.
CREATE FUNCTION campus.code_delivery() RETURNS TABLE(email text, off text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT g.email FROM campus.portal_logins p
   JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login) AND m.active
   JOIN campus.guardians g ON (g.school_id,g.id)=(p.school_id,p.guardian_id)
   WHERE p.school_id=campus.school_ctx() AND p.login=campus.user_ctx()),''),
  ARRAY(SELECT p.provider::text FROM campus.preferences p WHERE p.school_id=campus.school_ctx() AND NOT p.enabled)
$$;
REVOKE ALL ON FUNCTION campus.code_delivery() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.code_delivery() TO campus_api;
