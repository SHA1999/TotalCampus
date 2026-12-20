-- Duplicate merging, staff alerts, business-hour deadlines and escalation of missed first responses.

-- Merging duplicates moves calls and their recordings together, so this check waits for the end of the step.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO c FROM pg_constraint
  WHERE conrelid='campus.media'::regclass AND confrelid='campus.interactions'::regclass AND contype='f';
 EXECUTE format('ALTER TABLE campus.media RENAME CONSTRAINT %I TO media_call_fkey',c);
END $$;
ALTER TABLE campus.media ALTER CONSTRAINT media_call_fkey DEFERRABLE INITIALLY IMMEDIATE;

-- In-app alerts for staff: a lead assigned to them, a family reply, a task, a missed deadline.
CREATE TABLE campus.staff_alerts (
 school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 login text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('Assigned','Reply','Task','Overdue','Escalated','Visit')),
 lead uuid,
 body text NOT NULL CHECK(length(body) BETWEEN 1 AND 300),
 created timestamptz NOT NULL DEFAULT now(),
 read_at timestamptz,
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,login) REFERENCES campus.memberships,
 FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries
);
CREATE INDEX staff_alert_inbox ON campus.staff_alerts(school_id,login,created DESC);
ALTER TABLE campus.staff_alerts ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.staff_alerts FORCE ROW LEVEL SECURITY;
CREATE POLICY own_alerts ON campus.staff_alerts TO campus_api
 USING (school_id=campus.school_ctx() AND login=campus.user_ctx())
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx());
GRANT SELECT,UPDATE(read_at) ON campus.staff_alerts TO campus_api;

CREATE FUNCTION campus.alert_staff(target text, who text, what text, lead_id uuid, message text)
RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO campus.staff_alerts(school_id,login,kind,lead,body)
 SELECT target,who,what,lead_id,left(message,300) FROM campus.memberships m
 WHERE m.school_id=target AND m.user_id=who AND m.active
$$;
REVOKE ALL ON FUNCTION campus.alert_staff(text,text,text,uuid,text) FROM PUBLIC;

CREATE FUNCTION campus.lead_label(target text, lead_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT student||' (Class '||grade||')' FROM campus.enquiries WHERE school_id=target AND id=lead_id
$$;
REVOKE ALL ON FUNCTION campus.lead_label(text,uuid) FROM PUBLIC;

CREATE FUNCTION campus.alert_on_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 IF TG_TABLE_NAME='assignment_log' THEN
  IF NEW.owner IS DISTINCT FROM NEW.actor THEN
   PERFORM campus.alert_staff(NEW.school_id,NEW.owner,
    CASE WHEN NEW.reason='Escalation' THEN 'Escalated' ELSE 'Assigned' END,NEW.lead,
    'New lead for you: '||campus.lead_label(NEW.school_id,NEW.lead)
    ||CASE WHEN NEW.reason='Escalation' THEN ', moved after a missed first response' ELSE '' END);
  END IF;
 ELSIF TG_TABLE_NAME='interactions' THEN
  IF NEW.direction='Inbound' THEN
   SELECT owner INTO who FROM campus.contacts WHERE school_id=NEW.school_id AND lead=NEW.lead;
   PERFORM campus.alert_staff(NEW.school_id,who,'Reply',NEW.lead,
    CASE WHEN NEW.channel='Call' THEN 'Incoming call about ' ELSE NEW.channel||' reply about ' END
    ||campus.lead_label(NEW.school_id,NEW.lead));
  END IF;
 ELSIF TG_TABLE_NAME='tasks' THEN
  IF (TG_OP='INSERT' OR OLD.owner<>NEW.owner) AND NEW.owner IS DISTINCT FROM campus.user_ctx() AND NOT NEW.done THEN
   PERFORM campus.alert_staff(NEW.school_id,NEW.owner,'Task',NEW.lead,
    'Task for you: '||NEW.title||' · '||campus.lead_label(NEW.school_id,NEW.lead));
  END IF;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.alert_on_change() FROM PUBLIC;
CREATE TRIGGER alert_staff AFTER INSERT ON campus.assignment_log
 FOR EACH ROW EXECUTE FUNCTION campus.alert_on_change();
CREATE TRIGGER alert_staff AFTER INSERT ON campus.interactions
 FOR EACH ROW EXECUTE FUNCTION campus.alert_on_change();
CREATE TRIGGER alert_staff AFTER INSERT OR UPDATE OF owner ON campus.tasks
 FOR EACH ROW EXECUTE FUNCTION campus.alert_on_change();

-- Office hours for first-response deadlines. Without a row, or when switched off, hours run around the clock.
CREATE TABLE campus.crm_settings (
 school_id text PRIMARY KEY REFERENCES campus.schools,
 business_hours boolean NOT NULL DEFAULT false,
 days integer[] NOT NULL DEFAULT '{1,2,3,4,5,6}' CHECK(cardinality(days)>0 AND days <@ ARRAY[1,2,3,4,5,6,7]),
 opens integer NOT NULL DEFAULT 9 CHECK(opens BETWEEN 0 AND 23),
 closes integer NOT NULL DEFAULT 17 CHECK(closes BETWEEN 1 AND 24),
 version integer NOT NULL DEFAULT 1,
 CHECK(closes>opens)
);
ALTER TABLE campus.crm_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.crm_settings FORCE ROW LEVEL SECURITY;
CREATE POLICY crm_read ON campus.crm_settings FOR SELECT TO campus_api USING (
 school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor','Viewer']));
CREATE POLICY crm_admin ON campus.crm_settings TO campus_api
 USING (school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin']))
 WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin']));
GRANT SELECT,INSERT,UPDATE ON campus.crm_settings TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.crm_settings
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- When a reply is due: the given number of working hours after the start, counted in India time.
CREATE FUNCTION campus.response_due(target text, start timestamptz, hours integer) RETURNS timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 s campus.crm_settings; t timestamp := start AT TIME ZONE 'Asia/Kolkata';
 left_min integer := hours*60; open_at timestamp; close_at timestamp; free integer; n integer := 0;
BEGIN
 SELECT * INTO s FROM campus.crm_settings WHERE school_id=target;
 IF NOT coalesce(s.business_hours,false) THEN RETURN start+make_interval(hours=>hours); END IF;
 LOOP
  n := n+1;
  IF n>800 THEN RETURN start+make_interval(hours=>hours); END IF;
  open_at := date_trunc('day',t)+make_interval(hours=>s.opens);
  close_at := date_trunc('day',t)+make_interval(hours=>s.closes);
  IF extract(isodow FROM t)::int=ANY(s.days) AND t<close_at THEN
   IF t<open_at THEN t := open_at; END IF;
   free := (extract(epoch FROM close_at-t)/60)::int;
   IF left_min<=free THEN RETURN (t+make_interval(mins=>left_min)) AT TIME ZONE 'Asia/Kolkata'; END IF;
   left_min := left_min-free;
  END IF;
  t := date_trunc('day',t)+interval '1 day';
 END LOOP;
END $$;
REVOKE ALL ON FUNCTION campus.response_due(text,timestamptz,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.response_due(text,timestamptz,integer) TO campus_api;

CREATE OR REPLACE FUNCTION campus.sync_contact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pick record; agent text; s campus.stage_tasks;
BEGIN
 IF TG_OP='INSERT' THEN
   SELECT * INTO pick FROM campus.pick_owner(NEW.school_id,NEW.id);
   INSERT INTO campus.contacts(school_id,lead,name,phone,owner,deadline)
    VALUES(NEW.school_id,NEW.id,NEW.guardian,NEW.phone,pick.owner,campus.response_due(NEW.school_id,NEW.created,pick.hours))
    RETURNING owner INTO agent;
   INSERT INTO campus.assignment_log(school_id,lead,owner,rule_id,reason,actor)
    VALUES(NEW.school_id,NEW.id,agent,pick.rule_id,CASE WHEN agent=pick.owner THEN pick.reason ELSE 'Creator' END,
      campus.user_ctx());
 ELSE
   UPDATE campus.contacts SET name=NEW.guardian,phone=NEW.phone,revision=revision+1,
     opted=opted AND phone=NEW.phone,consent=consent AND phone=NEW.phone
     WHERE school_id=NEW.school_id AND lead=NEW.id RETURNING owner INTO agent;
 END IF;
 IF TG_OP='INSERT' OR OLD.stage<>NEW.stage THEN
  FOR s IN SELECT * FROM campus.stage_tasks t WHERE t.school_id=NEW.school_id AND t.active AND t.stage=NEW.stage
    AND (cardinality(t.sources)=0 OR NEW.source=ANY(t.sources)) ORDER BY t.title,t.id LOOP
   INSERT INTO campus.tasks(school_id,lead,owner,title,priority,due)
    VALUES(NEW.school_id,NEW.id,agent,s.title,s.priority,(now() AT TIME ZONE 'Asia/Kolkata')::date+s.due_days);
  END LOOP;
 END IF;
 RETURN NEW;
END $$;

-- A missed first response is escalated once. The owner always hears about it.
-- The rule that assigned the lead decides whether managers are told or the lead moves on.
ALTER TABLE campus.contacts ADD COLUMN escalated timestamptz;
CREATE FUNCTION campus.escalate_overdue(target text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k record; r campus.assignment_rules; pick record; n integer := 0;
BEGIN
 FOR k IN SELECT c.lead,c.owner FROM campus.contacts c JOIN campus.enquiries e ON (e.school_id,e.id)=(c.school_id,c.lead)
   WHERE c.school_id=target AND c.deadline<now() AND c.responded IS NULL AND c.escalated IS NULL
     AND e.stage NOT IN ('Admitted','Lost')
   ORDER BY c.deadline LIMIT 100 FOR UPDATE OF c SKIP LOCKED
 LOOP
  n := n+1;
  UPDATE campus.contacts SET escalated=now() WHERE school_id=target AND lead=k.lead;
  PERFORM campus.alert_staff(target,k.owner,'Overdue',k.lead,
   'First response overdue: '||campus.lead_label(target,k.lead));
  SELECT a.* INTO r FROM campus.assignment_log l JOIN campus.assignment_rules a ON (a.school_id,a.id)=(l.school_id,l.rule_id)
   WHERE l.school_id=target AND l.lead=k.lead AND l.reason IN ('Rule','Fallback','Default')
   ORDER BY l.created DESC LIMIT 1;
  CONTINUE WHEN r.id IS NULL OR r.escalation='None';
  IF r.escalation='Alert managers' THEN
   PERFORM campus.alert_staff(target,m.user_id,'Overdue',k.lead,
     'No first response yet from '||m2.display_name||': '||campus.lead_label(target,k.lead))
   FROM campus.memberships m JOIN campus.memberships m2 ON (m2.school_id,m2.user_id)=(target,k.owner)
   WHERE m.school_id=target AND m.active AND m.user_id<>k.owner
     AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','CRM Admin','CRM Manager'];
  ELSE
   SELECT * INTO pick FROM campus.pick_owner(target,k.lead,k.owner);
   CONTINUE WHEN pick.owner=k.owner;
   UPDATE campus.contacts SET owner=pick.owner,revision=revision+1,
     deadline=campus.response_due(target,now(),r.hours) WHERE school_id=target AND lead=k.lead;
   UPDATE campus.tasks SET owner=pick.owner WHERE school_id=target AND lead=k.lead AND owner=k.owner AND NOT done;
   INSERT INTO campus.assignment_log(school_id,lead,owner,previous,rule_id,reason,note)
    VALUES(target,k.lead,pick.owner,k.owner,r.id,'Escalation','No first response within '||r.hours||' hours');
   INSERT INTO campus.events(school_id,enquiry_id,actor,action)
    VALUES(target,k.lead,'staff-'||target,'Moved to '||pick.owner||' after a missed first response');
  END IF;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION campus.escalate_overdue(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.escalate_overdue(text) TO campus_worker;
