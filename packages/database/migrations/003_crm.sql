ALTER TABLE campus.memberships ADD COLUMN access_role text NOT NULL DEFAULT 'Admin'
  CHECK (access_role IN ('Admin','Counsellor','Viewer')),
  ADD COLUMN password_hash text, ADD COLUMN revision integer NOT NULL DEFAULT 1;

-- The old membership policy returns only the authenticated member. Expose a safe team directory.
CREATE FUNCTION campus.directory() RETURNS TABLE (login text, name text, role text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT user_id,display_name,access_role,active FROM campus.memberships
 WHERE school_id=campus.school_ctx() AND EXISTS(
  SELECT FROM campus.memberships WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
 )
$$;
CREATE FUNCTION campus.save_staff(login text, display text, requested text, enabled boolean, hashed text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
    AND user_id=campus.user_ctx() AND active AND access_role='Admin')
    OR login=campus.user_ctx() OR login='staff-'||campus.school_ctx() THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.memberships AS m(school_id,user_id,display_name,access_role,active,password_hash)
 VALUES(campus.school_ctx(),login,display,requested,enabled,hashed)
 ON CONFLICT(school_id,user_id) DO UPDATE SET display_name=display,access_role=requested,
    active=enabled,password_hash=coalesce(hashed,m.password_hash),revision=m.revision+1;
END $$;
REVOKE ALL ON FUNCTION campus.directory(), campus.save_staff(text,text,text,boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.directory(), campus.save_staff(text,text,text,boolean,text) TO campus_api;

CREATE TABLE campus.organisations (
 school_id text REFERENCES campus.schools, id uuid DEFAULT gen_random_uuid(), name text NOT NULL,
 city text NOT NULL, website text NOT NULL, PRIMARY KEY(school_id,id), UNIQUE(school_id,name)
);
CREATE TABLE campus.rules (
 school_id text REFERENCES campus.schools, source text, owner text NOT NULL, hours int NOT NULL CHECK(hours BETWEEN 1 AND 720),
 task text NOT NULL, trigger_stage text NOT NULL, PRIMARY KEY(school_id,source),
 FOREIGN KEY(school_id,owner) REFERENCES campus.memberships
);
CREATE TABLE campus.contacts (
 school_id text REFERENCES campus.schools, id uuid DEFAULT gen_random_uuid(), lead uuid, name text NOT NULL, phone text NOT NULL,
 email text NOT NULL DEFAULT '', org uuid, owner text NOT NULL, opted boolean NOT NULL DEFAULT false, consent boolean NOT NULL DEFAULT false,
 fields jsonb NOT NULL DEFAULT '{}', deadline timestamptz, responded timestamptz, revision int NOT NULL DEFAULT 1,
 PRIMARY KEY(school_id,id), UNIQUE(school_id,lead), FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries,
 FOREIGN KEY(school_id,org) REFERENCES campus.organisations, FOREIGN KEY(school_id,owner) REFERENCES campus.memberships
);
CREATE INDEX contact_phone ON campus.contacts(school_id,phone);
CREATE INDEX contact_email ON campus.contacts(school_id,lower(email));
CREATE TABLE campus.deals (
 school_id text, id uuid DEFAULT gen_random_uuid(), lead uuid NOT NULL,title text NOT NULL,
 amount bigint NOT NULL CHECK(amount>=0), stage text NOT NULL CHECK(stage IN ('Qualified','Proposal','Negotiation','Won','Lost')),
 probability int NOT NULL CHECK(probability BETWEEN 0 AND 100), due date NOT NULL, reason text NOT NULL, revision int NOT NULL DEFAULT 1,
 PRIMARY KEY(school_id,id), FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries
);
CREATE TABLE campus.tasks (
 school_id text, id uuid DEFAULT gen_random_uuid(), lead uuid NOT NULL, owner text NOT NULL,
 title text NOT NULL, priority text NOT NULL, due date NOT NULL, done boolean NOT NULL DEFAULT false,
 PRIMARY KEY(school_id,id), FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries,
 FOREIGN KEY(school_id,owner) REFERENCES campus.memberships
);
CREATE TABLE campus.templates (
 school_id text REFERENCES campus.schools, id uuid DEFAULT gen_random_uuid(), name text NOT NULL, channel text NOT NULL,
 subject text NOT NULL, body text NOT NULL, PRIMARY KEY(school_id,id), UNIQUE(school_id,channel,name)
);
CREATE TABLE campus.custom_fields (
 school_id text REFERENCES campus.schools, name text, PRIMARY KEY(school_id,name)
);
CREATE TABLE campus.interactions (
 school_id text, id uuid DEFAULT gen_random_uuid(), lead uuid NOT NULL, actor text NOT NULL,
 channel text NOT NULL, direction text NOT NULL, provider text NOT NULL, destination text NOT NULL,
 subject text NOT NULL DEFAULT '', body text NOT NULL DEFAULT '', status text NOT NULL, external_id text,
 seconds integer NOT NULL DEFAULT 0 CHECK(seconds>=0), created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,id), UNIQUE(school_id,provider,external_id), UNIQUE(school_id,lead,id),
 FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries, FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX lead_history ON campus.interactions(school_id,lead,created DESC);
CREATE TABLE campus.media (
 school_id text, id uuid DEFAULT gen_random_uuid(), lead uuid NOT NULL, call_id uuid, filename text NOT NULL,
 kind text NOT NULL, bytes int NOT NULL, payload bytea NOT NULL, created timestamptz NOT NULL DEFAULT now(),
 expires timestamptz, PRIMARY KEY(school_id,id), UNIQUE(school_id,call_id),
 FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries,
 FOREIGN KEY(school_id,lead,call_id) REFERENCES campus.interactions(school_id,lead,id)
);
CREATE TABLE campus.preferences (
 school_id text REFERENCES campus.schools, provider text, enabled boolean NOT NULL,
 retention int NOT NULL DEFAULT 30 CHECK(retention BETWEEN 1 AND 365), PRIMARY KEY(school_id,provider)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['contacts','organisations','deals','tasks','templates','rules','custom_fields','interactions','media','preferences'] LOOP
   EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
   EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
   EXECUTE format('CREATE POLICY crm_read ON campus.%I FOR SELECT TO campus_api USING (
     school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships))',t);
   EXECUTE format('CREATE POLICY crm_write ON campus.%I TO campus_api USING (
     school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships WHERE access_role=ANY(%L::text[])))
     WITH CHECK(school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships WHERE access_role=ANY(%L::text[])))',t,
     CASE WHEN t IN ('rules','preferences','custom_fields','templates') THEN '{Admin}' ELSE '{Admin,Counsellor}' END,
     CASE WHEN t IN ('rules','preferences','custom_fields','templates') THEN '{Admin}' ELSE '{Admin,Counsellor}' END);
   EXECUTE format('GRANT SELECT, INSERT, UPDATE ON campus.%I TO campus_api',t);
 END LOOP;
END $$;
GRANT DELETE ON campus.media,campus.rules,campus.templates TO campus_api;
CREATE POLICY expiry ON campus.media FOR DELETE TO campus_worker USING(school_id=campus.school_ctx() AND expires<=now());
CREATE POLICY expired_read ON campus.media FOR SELECT TO campus_worker USING(school_id=campus.school_ctx() AND expires<=now());
GRANT DELETE,SELECT(expires) ON campus.media TO campus_worker;

-- A guardian contact is specific to one application. A shared phone never merges siblings.
INSERT INTO campus.contacts(school_id,lead,name,phone,owner,deadline)
 SELECT school_id,id,guardian,phone,'staff-'||school_id,created+interval '24 hours' FROM campus.enquiries;
CREATE FUNCTION campus.sync_contact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE rule campus.rules; agent text;
BEGIN
 SELECT * INTO rule FROM campus.rules WHERE school_id=NEW.school_id AND source=NEW.source;
 IF rule.owner IS NOT NULL AND EXISTS (SELECT 1 FROM campus.directory() WHERE login=rule.owner AND active AND role<>'Viewer') THEN
   agent:=rule.owner;
 ELSE agent:='staff-'||NEW.school_id; END IF;
 IF TG_OP='INSERT' THEN
   INSERT INTO campus.contacts(school_id,lead,name,phone,owner,deadline)
    VALUES(NEW.school_id,NEW.id,NEW.guardian,NEW.phone,agent,NEW.created+make_interval(hours=>coalesce(rule.hours,24)));
 ELSE
   UPDATE campus.contacts SET name=NEW.guardian,phone=NEW.phone,revision=revision+1,
     opted=opted AND phone=NEW.phone,consent=consent AND phone=NEW.phone
     WHERE school_id=NEW.school_id AND lead=NEW.id RETURNING owner INTO agent;
 END IF;
 IF rule.task<>'' AND rule.trigger_stage=NEW.stage AND (TG_OP='INSERT' OR OLD.stage<>NEW.stage) THEN
   INSERT INTO campus.tasks(school_id,lead,owner,title,priority,due)
   VALUES(NEW.school_id,NEW.id,agent,rule.task,'Normal',CURRENT_DATE);
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER sync_contact AFTER INSERT OR UPDATE ON campus.enquiries
 FOR EACH ROW EXECUTE FUNCTION campus.sync_contact();
