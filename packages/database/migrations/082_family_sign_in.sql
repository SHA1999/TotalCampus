-- Students and new parents get a ready-made password. It is made when they open a protected one-time
-- link, so no password is ever stored or sent. Parents sign in with their mobile number or email, by
-- password or by a one-time code, whichever the school allows. See docs/family-sign-in.md.

-- What families may use. At least one way stays on.
ALTER TABLE campus.message_settings
 ADD COLUMN family_password boolean NOT NULL DEFAULT true,
 ADD COLUMN family_code boolean NOT NULL DEFAULT true,
 ADD CONSTRAINT family_way CHECK(family_password OR family_code);
GRANT INSERT(family_password,family_code),UPDATE(family_password,family_code) ON campus.message_settings TO campus_api;
-- Readable before anybody signs in.
CREATE FUNCTION campus.family_ways() RETURNS TABLE(school text, password boolean, code boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.name,coalesce(m.family_password,true),coalesce(m.family_code,true) FROM campus.schools s
  LEFT JOIN campus.message_settings m ON m.school_id=s.id WHERE s.id=campus.school_ctx()
$$;

-- `used` is when the sign-in details were shown. `send` asks the worker for the welcome message.
ALTER TABLE campus.account_activations
 ADD COLUMN send boolean NOT NULL DEFAULT false,
 ADD COLUMN tries integer NOT NULL DEFAULT 0 CHECK(tries BETWEEN 0 AND 5);
GRANT INSERT(send),UPDATE(send,tries) ON campus.account_activations TO campus_api;
CREATE INDEX activations_to_send ON campus.account_activations(school_id,created) WHERE send;
CREATE TRIGGER wake_worker AFTER INSERT OR UPDATE OF send ON campus.account_activations
 FOR EACH ROW WHEN (NEW.send) EXECUTE FUNCTION campus.wake_worker('messages');

CREATE OR REPLACE FUNCTION campus.message_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['Invitation','Reminder','Corrections','Payment','Payment failed','Confirmation','Sign-in details',
 'Cancelled','Review request'] $$;
-- Whose sign-in a message is about, and where that person can be reached. Without these a message that
-- moves on to another channel would go to the main contact of the lead, who can be another parent.
ALTER TABLE campus.lead_messages
 ADD COLUMN login text, ADD COLUMN phone text, ADD COLUMN email text,
 ADD FOREIGN KEY(school_id,login) REFERENCES campus.memberships;
CREATE INDEX lead_message_login ON campus.lead_messages(school_id,login,created DESC) WHERE login IS NOT NULL;
GRANT INSERT(login,phone,email) ON campus.lead_messages TO campus_api;

-- A sign-in that belongs only to a family. Staff who are also parents use the staff sign-in, so a code
-- on a phone is never a way around their two-step sign-in.
CREATE FUNCTION campus.is_family(roles text[]) RETURNS boolean LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT coalesce(cardinality(roles)>0 AND roles <@ ARRAY['Parent','Student'],false) $$;

-- The one active family sign-in with this mobile number, email or username. Nothing when several match.
CREATE FUNCTION campus.family_login(who text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN count(DISTINCT login)=1 THEN min(login) END FROM (
  SELECT p.login FROM campus.portal_logins p
  JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
  JOIN campus.guardians g ON (g.school_id,g.id)=(p.school_id,p.guardian_id)
  WHERE p.school_id=campus.school_ctx() AND m.active AND campus.is_family(m.profiles)
   AND CASE WHEN $1 ~ '^[6-9][0-9]{9}$' THEN g.phone=$1 WHEN strpos($1,'@')>0 THEN lower(g.email)=lower($1) ELSE false END
   AND EXISTS(SELECT FROM campus.student_guardians l
    WHERE (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id) AND l.status='Verified')
  UNION ALL
  SELECT m.user_id FROM campus.memberships m
  WHERE m.school_id=campus.school_ctx() AND m.active AND campus.is_family(m.profiles)
   AND (m.user_id=lower($1) OR ($1 ~ '^[6-9][0-9]{9}$' AND 'Parent'=ANY(m.profiles) AND m.recovery_phone=$1))
 ) x
$$;

-- Where codes for the sign-in in context go: its recovery mobile, else its guardian. A student's codes
-- go to a verified guardian, first one who has a sign-in, because the school keeps no number for a child.
CREATE FUNCTION campus.code_target() RETURNS TABLE(phone text, email text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(m.recovery_phone,g.phone,''),coalesce(g.email,'') FROM campus.memberships m
 LEFT JOIN campus.portal_logins p ON (p.school_id,p.login)=(m.school_id,m.user_id)
 LEFT JOIN LATERAL (SELECT x.phone,x.email FROM campus.guardians x
  WHERE x.school_id=p.school_id AND x.merged_into IS NULL AND (x.id=p.guardian_id OR (p.guardian_id IS NULL AND EXISTS(
   SELECT FROM campus.student_guardians l WHERE (l.school_id,l.guardian_id)=(x.school_id,x.id)
    AND l.student_id=p.student_id AND l.status='Verified')))
  ORDER BY EXISTS(SELECT FROM campus.portal_logins o WHERE (o.school_id,o.guardian_id)=(x.school_id,x.id)) DESC,
   x.phone<>'' DESC,x.id LIMIT 1) g ON true
 WHERE m.school_id=campus.school_ctx() AND m.user_id=campus.user_ctx() AND m.active
$$;
-- A code can go to someone who gave only an email.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.sign_in_codes'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%destination%';
 EXECUTE format('ALTER TABLE campus.sign_in_codes DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.sign_in_codes ADD CONSTRAINT code_destination CHECK(length(destination) BETWEEN 3 AND 200);

-- A new one-time link to the sign-in details, for a family sign-in this person looks after. The earlier
-- link stops working. The password changes only when the family opens the new one.
CREATE FUNCTION campus.issue_sign_in(target text, hashed text, issued timestamptz, deliver boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE p campus.portal_logins;
BEGIN
 IF NOT (campus.student_records_manager() OR campus.onboarding_staff()) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT x.* INTO p FROM campus.portal_logins x JOIN campus.memberships m ON (m.school_id,m.user_id)=(x.school_id,x.login)
  WHERE x.school_id=campus.school_ctx() AND x.login=target AND m.active AND campus.is_family(m.profiles);
 IF NOT FOUND OR (campus.my_branches() IS NOT NULL AND NOT CASE WHEN p.guardian_id IS NULL
   THEN campus.sees_student(p.student_id) ELSE campus.sees_guardian(p.guardian_id) END) THEN
  RETURN false;
 END IF;
 INSERT INTO campus.account_activations AS a(school_id,login,token_hash,expires,created,send)
  VALUES(campus.school_ctx(),target,hashed,issued+interval '14 days',issued,deliver)
  ON CONFLICT(school_id,login) DO UPDATE SET token_hash=excluded.token_hash,expires=excluded.expires,
   created=excluded.created,send=excluded.send,used=NULL,tries=0;
 PERFORM campus.audit_event('Account','Sign-in details issued',target,'{}'::jsonb);
 RETURN true;
END $$;

-- What became of the sign-in details of each family sign-in. For one student and their guardians, or
-- for the whole school when no student is given.
CREATE FUNCTION campus.sign_ins(pupil uuid) RETURNS TABLE(login text, name text, role text, guardian_id uuid, student_id uuid,
 students text[], contact boolean, issued bigint, ends timestamptz, opened timestamptz, waiting boolean,
 channel text, status text, detail text, sent timestamptz, last_sign_in timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.login,m.display_name,CASE WHEN p.guardian_id IS NULL THEN 'Student' ELSE 'Parent' END,p.guardian_id,p.student_id,
  kids.names,EXISTS(SELECT FROM campus.guardians g WHERE g.school_id=p.school_id AND g.merged_into IS NULL AND (g.phone<>'' OR g.email<>'')
   AND (g.id=p.guardian_id OR (p.guardian_id IS NULL AND EXISTS(SELECT FROM campus.student_guardians l
    WHERE (l.school_id,l.guardian_id,l.student_id)=(g.school_id,g.id,p.student_id) AND l.status='Verified')))),
  extract(epoch FROM a.created)::bigint,a.expires,a.used,coalesce(a.send,false),
  k.channel,k.status,k.detail,k.updated,
  (SELECT max(s.created) FROM campus.sessions s WHERE (s.school_id,s.login)=(p.school_id,p.login))
 FROM campus.portal_logins p
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login) AND m.active AND campus.is_family(m.profiles)
 LEFT JOIN campus.account_activations a ON (a.school_id,a.login)=(p.school_id,p.login)
 CROSS JOIN LATERAL (SELECT coalesce(array_agg(s.name ORDER BY s.name),'{}') AS names,array_agg(s.id) AS ids FROM campus.students s
  WHERE s.school_id=p.school_id AND (s.id=p.student_id OR s.id IN (SELECT l.student_id FROM campus.student_guardians l
   WHERE (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id) AND l.status='Verified'))) kids
 LEFT JOIN LATERAL (SELECT x.channel,x.status,x.detail,x.updated FROM campus.lead_messages x
  WHERE (x.school_id,x.login)=(p.school_id,p.login) AND x.created>=a.created
  ORDER BY x.created DESC,x.updated DESC LIMIT 1) k ON true
 WHERE p.school_id=campus.school_ctx() AND (SELECT campus.student_records_manager() OR campus.onboarding_staff())
  AND ($1 IS NULL OR $1=ANY(kids.ids))
  AND ((SELECT campus.my_branches()) IS NULL OR CASE WHEN p.guardian_id IS NULL THEN campus.sees_student(p.student_id)
   ELSE campus.sees_guardian(p.guardian_id) END)
$$;

-- As in 077. The welcome message now goes out by itself.
CREATE OR REPLACE FUNCTION campus.invite_parent(guardian uuid, login text, hashed text, issued timestamptz) RETURNS boolean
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
 INSERT INTO campus.account_activations(school_id,login,token_hash,expires,created,send)
  VALUES(campus.school_ctx(),login,hashed,issued+interval '14 days',issued,true);
 RETURN true;
END $$;
DROP FUNCTION campus.renew_invite(uuid,text,timestamptz);
DROP FUNCTION campus.open_invites(uuid);
-- The functions above took their place.
DROP FUNCTION campus.mobile_login(text);
DROP FUNCTION campus.recovery_destination();

REVOKE ALL ON FUNCTION campus.family_ways(),campus.is_family(text[]),campus.family_login(text),campus.code_target(),
 campus.issue_sign_in(text,text,timestamptz,boolean),campus.sign_ins(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_ways(),campus.is_family(text[]),campus.family_login(text),campus.code_target(),
 campus.issue_sign_in(text,text,timestamptz,boolean),campus.sign_ins(uuid) TO campus_api;
