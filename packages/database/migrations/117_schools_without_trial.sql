-- A school can go straight to its own server. Its account, code and invoices are here, but nobody signs in
-- here and it has no trial. See docs/platform.md.
ALTER TABLE campus.school_accounts ADD COLUMN own_server boolean NOT NULL DEFAULT false;

CREATE FUNCTION campus.add_own_server_school(target text, title text, wanted text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.platform_manager() OR target='platform' THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.schools(id,name) VALUES(target,title);
 DELETE FROM campus.school_directory WHERE school_id=target;
 INSERT INTO campus.school_directory(code,school_id) VALUES(wanted,target);
 UPDATE campus.school_accounts SET own_server=true,status='Active',trial_ends=NULL WHERE school_id=target;
END $$;

-- The public lookup below leaves out a school whose server is not ready, so the portal asks here instead.
CREATE FUNCTION campus.code_taken(wanted text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT campus.platform_role() IS NOT NULL AND EXISTS(SELECT FROM campus.school_directory WHERE code=wanted)
$$;

-- Until its server is ready, nobody finds the school by its code, and its public forms here stay closed.
CREATE OR REPLACE FUNCTION campus.find_school(wanted text)
RETURNS TABLE(code text, school text, name text, server text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT d.code, d.school_id, coalesce(s.name,d.name), d.server
 FROM campus.school_directory d LEFT JOIN campus.schools s ON s.id=d.school_id WHERE d.code=wanted
  AND NOT EXISTS(SELECT FROM campus.school_accounts a WHERE a.school_id=d.school_id AND a.own_server)
$$;
CREATE OR REPLACE FUNCTION campus.school_exists(wanted text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT wanted<>'platform' AND EXISTS(SELECT FROM campus.schools WHERE id=wanted)
  AND NOT EXISTS(SELECT FROM campus.school_accounts WHERE school_id=wanted AND own_server)
$$;

REVOKE ALL ON FUNCTION campus.add_own_server_school(text,text,text), campus.code_taken(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.add_own_server_school(text,text,text), campus.code_taken(text) TO campus_api;
