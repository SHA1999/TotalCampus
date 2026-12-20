-- Keycloak sign-in: which Keycloak account is which school membership, the server-side half of each
-- Keycloak session, and Keycloak's own sign-in events in the school audit log.
-- Versions 029 to 039 are left free for work in progress elsewhere.

ALTER TABLE campus.sessions DROP CONSTRAINT sessions_method_check, DROP CONSTRAINT sessions_end_reason_check;
ALTER TABLE campus.sessions
 ADD CONSTRAINT sessions_method_check CHECK (method IN
  ('Password','Password and code','Mobile code','Demo','Keycloak','Access token')),
 ADD CONSTRAINT sessions_end_reason_check CHECK (end_reason IN
  ('Signed out','Ended by user','Ended by administrator','Password changed','Account changed',
   'Ended by Keycloak','Signed in again'));

-- The verified issuer and subject decide the school and login. Nothing in a token names a school.
CREATE TABLE campus.identities (
  school_id text NOT NULL,
  login text NOT NULL,
  issuer text NOT NULL CHECK (issuer ~ '^https?://' AND length(issuer) <= 300),
  subject text NOT NULL CHECK (length(subject) BETWEEN 1 AND 100),
  linked timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, login),
  UNIQUE (issuer, subject),
  FOREIGN KEY (school_id, login) REFERENCES campus.memberships
);
ALTER TABLE campus.identities ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.identities FORCE ROW LEVEL SECURITY;
CREATE POLICY own_or_admin_read ON campus.identities FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (login=campus.user_ctx() OR (SELECT campus.school_admin())));
GRANT SELECT ON campus.identities TO campus_api;

CREATE TABLE campus.oidc_sessions (
  school_id text NOT NULL,
  session_id uuid NOT NULL,
  login text NOT NULL,
  -- Keycloak's id for the single sign-on session. Every app signed in from it shares this value.
  sid text NOT NULL CHECK (length(sid) BETWEEN 1 AND 100),
  client text NOT NULL CHECK (length(client) BETWEEN 1 AND 60),
  -- AES-256-GCM ciphertext.
  refresh_token text CHECK (length(refresh_token) <= 8000),
  -- When the last verified access token stops counting.
  fresh_until timestamptz NOT NULL,
  -- One request renews at a time. A renewal that dies frees the row after a few seconds.
  renewing_until timestamptz,
  -- A client sent its own access token, so there is nothing here to renew.
  presented boolean NOT NULL DEFAULT false,
  PRIMARY KEY (school_id, session_id),
  FOREIGN KEY (school_id, session_id) REFERENCES campus.sessions,
  FOREIGN KEY (school_id, login) REFERENCES campus.memberships,
  CHECK (NOT presented OR refresh_token IS NULL)
);
CREATE INDEX oidc_sessions_sid ON campus.oidc_sessions (school_id, login, sid);
-- A presented access token maps to one row, so ending that row also refuses the token.
CREATE UNIQUE INDEX oidc_sessions_presented ON campus.oidc_sessions (school_id, login, sid, client)
 WHERE presented;
ALTER TABLE campus.oidc_sessions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.oidc_sessions FORCE ROW LEVEL SECURITY;
CREATE POLICY own_or_admin_read ON campus.oidc_sessions FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (login=campus.user_ctx() OR (SELECT campus.school_admin())));
CREATE POLICY own_open ON campus.oidc_sessions FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx());
CREATE POLICY own_renew ON campus.oidc_sessions FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND login=campus.user_ctx())
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx());
GRANT SELECT, INSERT ON campus.oidc_sessions TO campus_api;
GRANT UPDATE (refresh_token, fresh_until, renewing_until) ON campus.oidc_sessions TO campus_api;

-- An ended session keeps no usable token.
CREATE FUNCTION campus.forget_tokens() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.oidc_sessions SET refresh_token=NULL WHERE school_id=NEW.school_id AND session_id=NEW.id;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.forget_tokens() FROM PUBLIC;
CREATE TRIGGER forget_tokens AFTER UPDATE OF ended ON campus.sessions
 FOR EACH ROW WHEN (OLD.ended IS NULL AND NEW.ended IS NOT NULL) EXECUTE FUNCTION campus.forget_tokens();

-- Runs before any school is known. Returns only the membership behind one Keycloak account.
CREATE FUNCTION campus.identity_login(iss text, sub text)
RETURNS TABLE(school text, login text, name text, active boolean, revision integer, profiles text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT i.school_id, i.login, m.display_name, m.active, m.revision, coalesce(m.profiles,ARRAY[m.access_role])
 FROM campus.identities i JOIN campus.memberships m ON (m.school_id,m.user_id)=(i.school_id,i.login)
 WHERE i.issuer=iss AND i.subject=sub
$$;

-- For administrators: records the Keycloak account of a member of their own school.
CREATE FUNCTION campus.link_identity(target text, iss text, sub text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT (SELECT campus.school_admin()) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.identities AS i(school_id,login,issuer,subject) VALUES (campus.school_ctx(),target,iss,sub)
 ON CONFLICT (school_id,login) DO UPDATE SET issuer=excluded.issuer, subject=excluded.subject, linked=now()
  WHERE (i.issuer,i.subject) IS DISTINCT FROM (excluded.issuer,excluded.subject);
END $$;

-- Ends what one Keycloak account has open: one single sign-on session, or all of them when none is named.
-- The API calls this after it has verified Keycloak's signed logout message.
CREATE FUNCTION campus.end_keycloak_sessions(iss text, sub text, kc_sid text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who campus.identities; n integer;
BEGIN
 SELECT * INTO who FROM campus.identities WHERE issuer=iss AND subject=sub;
 IF NOT FOUND THEN RETURN 0; END IF;
 UPDATE campus.sessions s SET ended=now(), end_reason='Ended by Keycloak'
 FROM campus.oidc_sessions o
 WHERE (o.school_id,o.session_id)=(s.school_id,s.id) AND s.school_id=who.school_id AND s.login=who.login
  AND s.ended IS NULL AND (kc_sid IS NULL OR o.sid=kc_sid);
 GET DIAGNOSTICS n = ROW_COUNT;
 IF n > 0 THEN
  INSERT INTO campus.audit_log(school_id,category,action,subject,detail)
  VALUES (who.school_id,'Sign-in','Signed out',who.login,jsonb_build_object('by','Keycloak','sessions',n));
 END IF;
 RETURN n;
END $$;

-- Failed sign-ins and credential changes happen inside Keycloak. Each event is copied in once.
ALTER TABLE campus.audit_log ADD COLUMN source_event text CHECK (length(source_event) <= 100);
CREATE UNIQUE INDEX audit_source_event ON campus.audit_log (school_id, source_event) WHERE source_event IS NOT NULL;
CREATE FUNCTION campus.audit_keycloak(event text, happened timestamptz, action text, detail jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.school_ctx() IS NULL OR campus.user_ctx() IS NULL OR event IS NULL OR happened > now()+interval '5 minutes'
    OR pg_column_size(detail) > 4096 THEN
  RAISE EXCEPTION 'Invalid audit event' USING ERRCODE='22023';
 END IF;
 INSERT INTO campus.audit_log(school_id,at,category,action,subject,detail,source_event)
 VALUES (campus.school_ctx(),happened,'Sign-in',action,campus.user_ctx(),coalesce(detail,'{}'),event)
 ON CONFLICT (school_id, source_event) WHERE source_event IS NOT NULL DO NOTHING;
 RETURN FOUND;
END $$;

REVOKE ALL ON FUNCTION campus.identity_login(text,text), campus.link_identity(text,text,text),
 campus.end_keycloak_sessions(text,text,text), campus.audit_keycloak(text,timestamptz,text,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.identity_login(text,text), campus.link_identity(text,text,text),
 campus.end_keycloak_sessions(text,text,text), campus.audit_keycloak(text,timestamptz,text,jsonb) TO campus_api;
