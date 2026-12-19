-- Secure sign-in: server-side sessions, lockout, mobile codes, two-step sign-in and an audit log.

-- Account security lives on the membership. The API reads its own row through the existing
-- self_access policy and changes it only through the functions below.
ALTER TABLE campus.memberships
  ADD COLUMN failed_logins integer NOT NULL DEFAULT 0 CHECK (failed_logins >= 0),
  ADD COLUMN locked_until timestamptz,
  ADD COLUMN password_changed timestamptz,
  ADD COLUMN recovery_phone text CHECK (recovery_phone ~ '^[6-9][0-9]{9}$'),
  -- AES-256-GCM ciphertext. The key stays in the server home, never in the database.
  ADD COLUMN totp_secret text CHECK (totp_secret IS NULL OR length(totp_secret) BETWEEN 40 AND 200),
  ADD COLUMN totp_enabled timestamptz,
  ADD COLUMN totp_step bigint,
  ADD COLUMN recovery_codes text[] CHECK (recovery_codes IS NULL OR cardinality(recovery_codes) <= 10),
  ADD CONSTRAINT totp_needs_secret CHECK (totp_enabled IS NULL OR totp_secret IS NOT NULL);

CREATE FUNCTION campus.school_admin() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
   AND user_id=campus.user_ctx() AND active AND 'Admin'=ANY(coalesce(profiles,ARRAY[access_role])))
$$;

-- One row per signed-in browser tab. Revoking a row ends that sign-in at its next request.
CREATE TABLE campus.sessions (
  school_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  login text NOT NULL,
  method text NOT NULL CHECK (method IN ('Password','Password and code','Mobile code','Demo')),
  client text NOT NULL DEFAULT '' CHECK (length(client) <= 160),
  created timestamptz NOT NULL DEFAULT now(),
  seen timestamptz NOT NULL DEFAULT now(),
  expires timestamptz NOT NULL,
  ended timestamptz,
  ended_by text,
  end_reason text CHECK (end_reason IN ('Signed out','Ended by user','Ended by administrator','Password changed','Account changed')),
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, login) REFERENCES campus.memberships,
  FOREIGN KEY (school_id, ended_by) REFERENCES campus.memberships,
  CHECK (expires > created),
  CHECK ((ended IS NULL) = (end_reason IS NULL))
);
CREATE INDEX sessions_open ON campus.sessions (school_id, login, created DESC) WHERE ended IS NULL;
CREATE INDEX sessions_recent ON campus.sessions (school_id, created DESC);
ALTER TABLE campus.sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_or_admin_read ON campus.sessions FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (login=campus.user_ctx() OR (SELECT campus.school_admin())));
-- The API opens a row only after it has checked the credentials for this login.
CREATE POLICY own_open ON campus.sessions FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx() AND ended IS NULL);
CREATE POLICY own_or_admin_end ON campus.sessions FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (login=campus.user_ctx() OR (SELECT campus.school_admin())))
 WITH CHECK (school_id=campus.school_ctx() AND (login=campus.user_ctx() OR (SELECT campus.school_admin())));
GRANT SELECT, INSERT (school_id, id, login, method, client, expires) ON campus.sessions TO campus_api;
GRANT UPDATE (seen, ended, ended_by, end_reason) ON campus.sessions TO campus_api;

-- One-time codes sent to a mobile number, for parent sign-in and password resets. Only hashes are kept.
CREATE TABLE campus.sign_in_codes (
  school_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  login text NOT NULL,
  purpose text NOT NULL CHECK (purpose IN ('Sign in','Password reset')),
  destination text NOT NULL CHECK (destination ~ '^[6-9][0-9]{9}$'),
  code_hash text NOT NULL CHECK (code_hash ~ '^[0-9a-f]{64}$'),
  attempts integer NOT NULL DEFAULT 0 CHECK (attempts BETWEEN 0 AND 5),
  created timestamptz NOT NULL DEFAULT now(),
  expires timestamptz NOT NULL,
  used timestamptz,
  PRIMARY KEY (school_id, id),
  FOREIGN KEY (school_id, login) REFERENCES campus.memberships,
  CHECK (expires > created AND expires <= created + interval '15 minutes')
);
CREATE INDEX sign_in_codes_open ON campus.sign_in_codes (school_id, login, purpose, created DESC);
ALTER TABLE campus.sign_in_codes ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.sign_in_codes FORCE ROW LEVEL SECURITY;
CREATE POLICY own_codes ON campus.sign_in_codes TO campus_api
 USING (school_id=campus.school_ctx() AND login=campus.user_ctx())
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx());
GRANT SELECT, INSERT (school_id, login, purpose, destination, code_hash, expires) ON campus.sign_in_codes TO campus_api;
GRANT UPDATE (attempts, used) ON campus.sign_in_codes TO campus_api;

-- Append-only. Nobody receives UPDATE or DELETE. Rows are written by the functions and triggers below.
CREATE TABLE campus.audit_log (
  school_id text NOT NULL REFERENCES campus.schools,
  id bigint GENERATED ALWAYS AS IDENTITY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  -- Who did it. Empty for sign-in attempts and for system work.
  actor text CHECK (length(actor) <= 40),
  category text NOT NULL CHECK (category IN ('Sign-in','Account','Record')),
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 60),
  -- The login a sign-in or account event is about. Not a foreign key, so unknown logins are kept.
  subject text CHECK (length(subject) <= 40),
  entity text CHECK (length(entity) <= 60),
  record text CHECK (length(record) <= 200),
  detail jsonb NOT NULL DEFAULT '{}' CHECK (jsonb_typeof(detail)='object'),
  PRIMARY KEY (school_id, id)
);
CREATE INDEX audit_recent ON campus.audit_log (school_id, id DESC);
CREATE INDEX audit_people ON campus.audit_log (school_id, coalesce(actor, subject), id DESC);
ALTER TABLE campus.audit_log ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.audit_log FORCE ROW LEVEL SECURITY;
CREATE POLICY admin_read ON campus.audit_log FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.school_admin()));
GRANT SELECT ON campus.audit_log TO campus_api;

-- Sign-in events are about the login in context. Account events are by it.
CREATE FUNCTION campus.audit_event(category text, action text, subject text, detail jsonb)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.school_ctx() IS NULL OR campus.user_ctx() IS NULL OR category NOT IN ('Sign-in','Account')
    OR pg_column_size(detail) > 4096 THEN
  RAISE EXCEPTION 'Invalid audit event' USING ERRCODE='22023';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,subject,detail)
 VALUES (campus.school_ctx(),
  CASE WHEN category='Account' THEN campus.user_ctx() END,
  category, action,
  CASE WHEN category='Sign-in' THEN campus.user_ctx() ELSE coalesce(subject,campus.user_ctx()) END,
  coalesce(detail,'{}'));
END $$;

-- Records which fields changed. Secrets and bookkeeping columns are left out and long values are cut.
CREATE FUNCTION campus.audit_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 o jsonb; n jsonb; r jsonb; d jsonb := '{}'; k text; rid text;
BEGIN
 IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW); END IF;
 r := coalesce(n, o);
 FOR k IN SELECT jsonb_object_keys(r) LOOP
  CONTINUE WHEN k IN ('school_id','version','revision','updated','created','failed_logins','locked_until','totp_step')
   OR k ~ '(hash|secret|token|password|codes)';
  CONTINUE WHEN TG_OP='UPDATE' AND (o->k) IS NOT DISTINCT FROM (n->k);
  CONTINUE WHEN TG_OP='INSERT' AND jsonb_typeof(n->k)='null';
  d := d || jsonb_build_object(k, CASE TG_OP
   WHEN 'UPDATE' THEN jsonb_build_array(left(o->>k,200), left(n->>k,200))
   WHEN 'INSERT' THEN to_jsonb(left(n->>k,200))
   ELSE to_jsonb(left(o->>k,200)) END);
 END LOOP;
 IF TG_OP='UPDATE' AND d='{}' THEN RETURN NULL; END IF;
 rid := coalesce(r->>'id', r->>'user_id', r->>'login',
  (SELECT string_agg(value,'/' ORDER BY key) FROM jsonb_each_text(r) WHERE key LIKE '%\_id' AND key<>'school_id'));
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record,detail)
 VALUES (r->>'school_id', campus.user_ctx(), 'Record',
  CASE TG_OP WHEN 'INSERT' THEN 'Created' WHEN 'UPDATE' THEN 'Changed' ELSE 'Deleted' END,
  TG_TABLE_NAME, left(rid,200), d);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.audit_change() FROM PUBLIC;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['memberships','portal_logins','students','guardians','student_guardians','enquiries',
   'annual_enrolments','employees','salaries','pay_runs','staff_leave','student_leave','fee_plans','fee_bills',
   'fee_payments','journal_entries','accounts','supplier_payments','report_cards','notices'] LOOP
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.%I
   FOR EACH ROW EXECUTE FUNCTION campus.audit_change()', t);
 END LOOP;
END $$;

-- Counts a failed attempt for the login in context, or clears the count. Five failures lock it for 15 minutes.
CREATE FUNCTION campus.record_login(succeeded boolean) RETURNS timestamptz
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE until timestamptz;
BEGIN
 UPDATE campus.memberships SET
  failed_logins = CASE WHEN succeeded THEN 0 WHEN locked_until > now() THEN failed_logins
   WHEN failed_logins >= 4 THEN 0 ELSE failed_logins + 1 END,
  locked_until = CASE WHEN succeeded THEN NULL WHEN locked_until > now() THEN locked_until
   WHEN failed_logins >= 4 THEN now() + interval '15 minutes' END
 WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx()
 RETURNING locked_until INTO until;
 RETURN until;
END $$;

-- Changes the password of the login in context and clears a lock. The trigger below ends its sessions.
CREATE FUNCTION campus.set_own_password(hashed text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r integer;
BEGIN
 IF hashed !~ '^[0-9a-f]{32,64}:[0-9a-f]{128}$' THEN
  RAISE EXCEPTION 'Invalid password hash' USING ERRCODE='22023';
 END IF;
 UPDATE campus.memberships SET password_hash=hashed, password_changed=now(), revision=revision+1,
  failed_logins=0, locked_until=NULL
 WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
 RETURNING revision INTO r;
 IF r IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN r;
END $$;

CREATE FUNCTION campus.set_recovery_phone(phone text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.memberships SET recovery_phone=nullif(phone,'')
 WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
$$;

-- Stores a pending secret (enabled false), turns it on with recovery codes, or clears it.
CREATE FUNCTION campus.set_two_step(secret text, enabled boolean, codes text[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.memberships SET
  totp_secret = CASE WHEN secret IS NULL AND enabled THEN totp_secret ELSE secret END,
  totp_enabled = CASE WHEN enabled THEN now() END,
  totp_step = NULL, recovery_codes = CASE WHEN enabled THEN codes END
 WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
  AND NOT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student'];
 IF NOT FOUND THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
END $$;

-- Accepts a time step once, so a code cannot be replayed.
CREATE FUNCTION campus.use_two_step(step bigint) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH u AS (UPDATE campus.memberships SET totp_step=step
  WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND totp_enabled IS NOT NULL
   AND (totp_step IS NULL OR totp_step < step) RETURNING 1)
 SELECT EXISTS(SELECT FROM u)
$$;

CREATE FUNCTION campus.use_recovery_code(hashed text) RETURNS boolean
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH u AS (UPDATE campus.memberships SET recovery_codes=array_remove(recovery_codes,hashed)
  WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND totp_enabled IS NOT NULL
   AND hashed=ANY(recovery_codes) RETURNING 1)
 SELECT EXISTS(SELECT FROM u)
$$;

-- The one active parent sign-in whose verified guardian record, or own recovery number, has this mobile.
-- Returns nothing when no login or more than one login matches.
CREATE FUNCTION campus.mobile_login(phone text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN count(DISTINCT login)=1 THEN min(login) END FROM (
  SELECT p.login FROM campus.portal_logins p
  JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
  JOIN campus.guardians g ON (g.school_id,g.id)=(p.school_id,p.guardian_id)
  WHERE p.school_id=campus.school_ctx() AND m.active AND 'Parent'=ANY(m.profiles) AND g.phone=$1
   AND EXISTS(SELECT FROM campus.student_guardians l WHERE (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id) AND l.status='Verified')
  UNION ALL
  SELECT m.user_id FROM campus.memberships m
  WHERE m.school_id=campus.school_ctx() AND m.active AND 'Parent'=ANY(m.profiles) AND m.recovery_phone=$1
 ) x WHERE $1 ~ '^[6-9][0-9]{9}$'
$$;

-- Where a reset code for the login in context goes: its recovery number, else a linked guardian's mobile.
CREATE FUNCTION campus.recovery_destination() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(m.recovery_phone, (SELECT nullif(g.phone,'') FROM campus.portal_logins p
   JOIN campus.guardians g ON (g.school_id,g.id)=(p.school_id,p.guardian_id)
   WHERE (p.school_id,p.login)=(m.school_id,m.user_id)))
 FROM campus.memberships m
 WHERE m.school_id=campus.school_ctx() AND m.user_id=campus.user_ctx() AND m.active
$$;

-- For administrators: every sign-in at the school with its security state.
CREATE FUNCTION campus.account_security() RETURNS TABLE(login text, name text, profiles text[], active boolean,
 two_step boolean, locked_until timestamptz, password_changed timestamptz, last_sign_in timestamptz, open_sessions bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id, m.display_name, coalesce(m.profiles,ARRAY[m.access_role]), m.active,
  m.totp_enabled IS NOT NULL, CASE WHEN m.locked_until > now() THEN m.locked_until END, m.password_changed,
  (SELECT max(s.created) FROM campus.sessions s WHERE (s.school_id,s.login)=(m.school_id,m.user_id)),
  (SELECT count(*) FROM campus.sessions s WHERE (s.school_id,s.login)=(m.school_id,m.user_id)
    AND s.ended IS NULL AND s.expires > now())
 FROM campus.memberships m
 WHERE m.school_id=campus.school_ctx() AND (SELECT campus.school_admin())
 ORDER BY m.display_name
$$;

-- For administrators: unlock a sign-in, turn off its two-step sign-in, or end all its sessions.
CREATE FUNCTION campus.secure_account(target text, change text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT (SELECT campus.school_admin()) OR change NOT IN ('unlock','resetTwoStep','endSessions')
    OR (target=campus.user_ctx() AND change='resetTwoStep') THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF change='unlock' THEN
  UPDATE campus.memberships SET failed_logins=0, locked_until=NULL
  WHERE school_id=campus.school_ctx() AND user_id=target;
 ELSIF change='resetTwoStep' THEN
  UPDATE campus.memberships SET totp_secret=NULL, totp_enabled=NULL, totp_step=NULL, recovery_codes=NULL
  WHERE school_id=campus.school_ctx() AND user_id=target;
 ELSE
  UPDATE campus.sessions SET ended=now(), ended_by=campus.user_ctx(), end_reason='Ended by administrator'
  WHERE school_id=campus.school_ctx() AND login=target AND ended IS NULL;
 END IF;
 RETURN FOUND;
END $$;

-- Changing a membership's role, status or password from Team access ends its sessions.
CREATE FUNCTION campus.end_changed_sessions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.revision > OLD.revision AND (NEW.password_hash IS DISTINCT FROM OLD.password_hash
   OR NEW.active IS DISTINCT FROM OLD.active OR NEW.profiles IS DISTINCT FROM OLD.profiles
   OR NEW.access_role IS DISTINCT FROM OLD.access_role) THEN
  UPDATE campus.sessions SET ended=now(), end_reason=
   CASE WHEN NEW.password_hash IS DISTINCT FROM OLD.password_hash THEN 'Password changed' ELSE 'Account changed' END
  WHERE school_id=NEW.school_id AND login=NEW.user_id AND ended IS NULL;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.end_changed_sessions() FROM PUBLIC;
CREATE TRIGGER end_changed_sessions AFTER UPDATE ON campus.memberships
 FOR EACH ROW EXECUTE FUNCTION campus.end_changed_sessions();

REVOKE ALL ON FUNCTION campus.school_admin(), campus.audit_event(text,text,text,jsonb),
 campus.record_login(boolean), campus.set_own_password(text), campus.set_recovery_phone(text),
 campus.set_two_step(text,boolean,text[]), campus.use_two_step(bigint), campus.use_recovery_code(text),
 campus.mobile_login(text), campus.recovery_destination(), campus.account_security(),
 campus.secure_account(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.school_admin(), campus.audit_event(text,text,text,jsonb),
 campus.record_login(boolean), campus.set_own_password(text), campus.set_recovery_phone(text),
 campus.set_two_step(text,boolean,text[]), campus.use_two_step(bigint), campus.use_recovery_code(text),
 campus.mobile_login(text), campus.recovery_destination(), campus.account_security(),
 campus.secure_account(text,text) TO campus_api;
