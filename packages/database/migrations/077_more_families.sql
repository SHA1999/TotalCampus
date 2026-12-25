-- The office invites a parent from the student record. The parent chooses a password from a one-time link.
-- False when another sign-in already has this name, so the caller tries the next one.
CREATE FUNCTION campus.invite_parent(guardian uuid, login text, hashed text, issued timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.student_records_manager() OR login !~ '^parent-[0-9]{6}$' OR NOT EXISTS(
   SELECT FROM campus.guardians g JOIN campus.student_guardians l ON (l.school_id,l.guardian_id)=(g.school_id,g.id)
   WHERE g.school_id=campus.school_ctx() AND g.id=guardian AND g.merged_into IS NULL AND l.status='Verified') THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.memberships(school_id,user_id,display_name,access_role,profiles,active)
  SELECT g.school_id,login,left(g.name,100),'Viewer',ARRAY['Parent'],true FROM campus.guardians g
  WHERE g.school_id=campus.school_ctx() AND g.id=guardian ON CONFLICT DO NOTHING;
 IF NOT FOUND THEN RETURN false; END IF;
 INSERT INTO campus.portal_logins(school_id,login,guardian_id,actor)
  VALUES(campus.school_ctx(),login,guardian,campus.user_ctx());
 INSERT INTO campus.account_activations(school_id,login,token_hash,expires,created)
  VALUES(campus.school_ctx(),login,hashed,issued+interval '14 days',issued);
 RETURN true;
END $$;
-- A new link for a parent who has not chosen a password yet. The old link stops working.
CREATE FUNCTION campus.renew_invite(guardian uuid, hashed text, issued timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.student_records_manager() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 UPDATE campus.account_activations a SET token_hash=hashed,created=issued,expires=issued+interval '14 days'
  FROM campus.portal_logins p WHERE a.school_id=campus.school_ctx() AND (p.school_id,p.login)=(a.school_id,a.login)
   AND p.guardian_id=guardian AND a.used IS NULL;
 RETURN FOUND;
END $$;
-- Parents of one student who have a link and no password yet.
CREATE FUNCTION campus.open_invites(student uuid) RETURNS TABLE(guardian_id uuid, login text, issued bigint, ends timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.guardian_id,p.login,extract(epoch FROM a.created)::bigint,a.expires FROM campus.student_guardians l
  JOIN campus.portal_logins p ON (p.school_id,p.guardian_id)=(l.school_id,l.guardian_id)
  JOIN campus.account_activations a ON (a.school_id,a.login)=(p.school_id,p.login)
  WHERE l.school_id=campus.school_ctx() AND l.student_id=student AND l.status='Verified' AND a.used IS NULL
   AND (SELECT campus.student_records_manager())
$$;
REVOKE ALL ON FUNCTION campus.invite_parent(uuid,text,text,timestamptz),campus.renew_invite(uuid,text,timestamptz),
 campus.open_invites(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.invite_parent(uuid,text,text,timestamptz),campus.renew_invite(uuid,text,timestamptz),
 campus.open_invites(uuid) TO campus_api;

-- Staff who are also parents pay for their own children online, like every parent.
GRANT EXECUTE ON FUNCTION campus.family_guardian() TO campus_api;
ALTER POLICY family_order ON campus.payment_orders WITH CHECK (
 school_id=campus.school_ctx() AND created_by=campus.user_ctx() AND (SELECT campus.family_guardian()) IS NOT NULL
 AND campus.family_owns_bills(allocations));
