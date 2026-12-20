-- Lead assignment rules, lost leads and online applications as CRM leads.
-- A rule matches a lead by source, class, campaign and the time it arrives, then picks one counsellor
-- from a pool. The first matching rule decides. See docs/crm-assignment.md.

-- Leads can be closed as lost with a reason, and reopened by moving them to another stage.
ALTER TABLE campus.enquiries DROP CONSTRAINT enquiries_stage_check;
ALTER TABLE campus.enquiries ADD CONSTRAINT enquiries_stage_check
 CHECK(stage IN ('New','Contacted','Visit scheduled','Applied','Admitted','Lost'));
ALTER TABLE campus.enquiries ADD COLUMN lost_reason text NOT NULL DEFAULT ''
 CHECK(length(lost_reason)<=200);
ALTER TABLE campus.enquiries ADD CONSTRAINT lost_needs_reason CHECK((stage='Lost')=(lost_reason<>''));
GRANT UPDATE(lost_reason) ON campus.enquiries TO campus_api;

-- A counsellor who is away receives no new leads until the day after this date.
ALTER TABLE campus.memberships ADD COLUMN away_until date;

CREATE TABLE campus.assignment_rules (
 school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 -- Lower numbers are checked first.
 priority integer NOT NULL CHECK(priority BETWEEN 1 AND 999),
 active boolean NOT NULL DEFAULT true,
 -- Empty arrays and an empty campaign match every lead.
 sources text[] NOT NULL DEFAULT '{}',
 grade_from integer NOT NULL DEFAULT 1 CHECK(grade_from BETWEEN 1 AND 12),
 grade_to integer NOT NULL DEFAULT 12 CHECK(grade_to BETWEEN 1 AND 12),
 campaign text NOT NULL DEFAULT '' CHECK(length(campaign)<=80),
 -- ISO weekdays, 1 is Monday. Hours are India time, from inclusive and to exclusive.
 days integer[] NOT NULL DEFAULT '{}' CHECK(days <@ ARRAY[1,2,3,4,5,6,7]),
 hour_from integer NOT NULL DEFAULT 0 CHECK(hour_from BETWEEN 0 AND 23),
 hour_to integer NOT NULL DEFAULT 24 CHECK(hour_to BETWEEN 1 AND 24),
 method text NOT NULL CHECK(method IN ('Fixed','Round robin','Load balanced')),
 pool text[] NOT NULL CHECK(cardinality(pool) BETWEEN 1 AND 50),
 -- Open leads a counsellor may hold before this rule skips them. Null means no limit.
 cap integer CHECK(cap BETWEEN 1 AND 10000),
 -- First-response target for leads this rule assigns.
 hours integer NOT NULL DEFAULT 24 CHECK(hours BETWEEN 1 AND 720),
 fallback text,
 escalation text NOT NULL DEFAULT 'None' CHECK(escalation IN ('None','Alert managers','Reassign')),
 last_assigned text,
 version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,fallback) REFERENCES campus.memberships,
 CHECK(grade_to>=grade_from), CHECK(hour_to>hour_from)
);

-- Tasks created when a lead enters a stage. This used to be part of the one-owner rule.
CREATE TABLE campus.stage_tasks (
 school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
 stage text NOT NULL CHECK(stage IN ('New','Contacted','Visit scheduled','Applied','Admitted','Lost')),
 title text NOT NULL CHECK(length(title) BETWEEN 1 AND 120),
 sources text[] NOT NULL DEFAULT '{}',
 priority text NOT NULL DEFAULT 'Normal' CHECK(priority IN ('High','Normal','Low')),
 -- Days after the stage change that the task is due.
 due_days integer NOT NULL DEFAULT 0 CHECK(due_days BETWEEN 0 AND 60),
 active boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(school_id,id)
);

-- Every change of lead owner and why it happened.
CREATE TABLE campus.assignment_log (
 school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 lead uuid NOT NULL, owner text NOT NULL, previous text,
 -- The rule that matched, if any. Kept when the rule is later removed.
 rule_id uuid,
 reason text NOT NULL CHECK(reason IN
  ('Rule','Family','Fallback','Default','Creator','Manual','Escalation','Redistribution','Merge')),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=200),
 actor text,
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries,
 FOREIGN KEY(school_id,owner) REFERENCES campus.memberships
);
CREATE INDEX assignment_history ON campus.assignment_log(school_id,lead,created DESC);
CREATE INDEX assignment_recent ON campus.assignment_log(school_id,owner,created DESC);
CREATE INDEX contact_owner ON campus.contacts(school_id,owner);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['assignment_rules','stage_tasks','assignment_log'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY crm_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'',''CRM User'',''Counsellor'',''Viewer'']))',t);
  EXECUTE format('CREATE POLICY staff_only ON campus.%I AS RESTRICTIVE TO campus_api
    USING (NOT (SELECT campus.family_only())) WITH CHECK (NOT (SELECT campus.family_only()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['assignment_rules','stage_tasks'] LOOP
  EXECUTE format('CREATE POLICY crm_admin ON campus.%I TO campus_api USING (
    school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'']))
    WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'']))',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON campus.%I TO campus_api',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.%I
    FOR EACH ROW EXECUTE FUNCTION campus.audit_change()',t);
 END LOOP;
END $$;
CREATE POLICY crm_write ON campus.assignment_log FOR INSERT TO campus_api WITH CHECK (
 school_id=campus.school_ctx() AND actor=campus.user_ctx()
 AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor']));
CREATE POLICY assigned_leads ON campus.assignment_log AS RESTRICTIVE FOR SELECT TO campus_api
 USING (NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.contacts c WHERE c.lead=assignment_log.lead));
GRANT SELECT,INSERT ON campus.assignment_log TO campus_api;

-- Earlier one-owner rules become Fixed rules with the same owner and deadline, and their tasks
-- become stage tasks, so schools keep the same behaviour.
INSERT INTO campus.assignment_rules(school_id,id,name,priority,sources,method,pool,hours)
 SELECT school_id,gen_random_uuid(),source||' leads',
   (row_number() OVER (PARTITION BY school_id ORDER BY source))::int*10,ARRAY[source],'Fixed',ARRAY[owner],hours
 FROM campus.rules;
INSERT INTO campus.stage_tasks(school_id,id,stage,title,sources)
 SELECT school_id,gen_random_uuid(),trigger_stage,task,ARRAY[source] FROM campus.rules WHERE task<>'';

-- Counsellors that can take a new lead today, with how many open leads each holds.
CREATE FUNCTION campus.lead_load(target text)
RETURNS TABLE(login text, open_leads integer, away boolean, on_leave boolean, last_assigned timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,
  (SELECT count(*)::int FROM campus.contacts k JOIN campus.enquiries o ON (o.school_id,o.id)=(k.school_id,k.lead)
    WHERE k.school_id=m.school_id AND k.owner=m.user_id AND o.stage NOT IN ('Admitted','Lost')),
  coalesce(m.away_until>=(now() AT TIME ZONE 'Asia/Kolkata')::date,false),
  EXISTS(SELECT FROM campus.employees w JOIN campus.staff_leave v ON (v.school_id,v.employee_id)=(w.school_id,w.id)
    WHERE w.school_id=m.school_id AND w.login=m.user_id AND v.status='Approved'
    AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN v.from_day AND v.to_day),
  (SELECT max(l.created) FROM campus.assignment_log l WHERE l.school_id=m.school_id AND l.owner=m.user_id)
 FROM campus.memberships m
 WHERE m.school_id=target AND m.active AND m.access_role<>'Viewer'
$$;

-- Chooses the owner for a lead. The school is named explicitly because public forms have no session.
-- skip names a counsellor to leave out, used when a missed deadline moves the lead on.
CREATE FUNCTION campus.pick_owner(target text, lead_id uuid, skip text DEFAULT NULL)
RETURNS TABLE(owner text, rule_id uuid, hours integer, reason text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 e campus.enquiries; r campus.assignment_rules; pick text; matched boolean := false;
 local timestamp := now() AT TIME ZONE 'Asia/Kolkata';
BEGIN
 IF campus.school_ctx() IS NOT NULL AND campus.school_ctx()<>target THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO e FROM campus.enquiries x WHERE x.school_id=target AND x.id=lead_id;
 IF e.id IS NULL THEN RAISE EXCEPTION 'Unknown lead'; END IF;
 -- A family that already has a counsellor keeps them, so siblings share one person.
 IF skip IS NULL AND e.phone<>'' THEN
  SELECT k.owner INTO pick FROM campus.contacts k
   JOIN campus.enquiries o ON (o.school_id,o.id)=(k.school_id,k.lead)
   JOIN campus.lead_load(target) l ON l.login=k.owner
   WHERE k.school_id=target AND k.lead<>lead_id AND k.phone=e.phone AND o.stage<>'Lost'
     AND k.owner<>'staff-'||target AND NOT l.away AND NOT l.on_leave
   ORDER BY o.created DESC LIMIT 1;
  IF pick IS NOT NULL THEN
   RETURN QUERY SELECT pick,NULL::uuid,24,'Family'; RETURN;
  END IF;
 END IF;
 FOR r IN SELECT * FROM campus.assignment_rules x WHERE x.school_id=target AND x.active
   AND (cardinality(x.sources)=0 OR e.source=ANY(x.sources))
   AND e.grade BETWEEN x.grade_from AND x.grade_to
   AND (x.campaign='' OR position(lower(x.campaign) IN lower(coalesce(e.profile->>'campaign','')))>0)
   AND (cardinality(x.days)=0 OR extract(isodow FROM local)::int=ANY(x.days))
   AND extract(hour FROM local)::int>=x.hour_from AND extract(hour FROM local)::int<x.hour_to
   ORDER BY x.priority,x.name,x.id LIMIT 1 FOR UPDATE
 LOOP
  matched := true;
  SELECT p.login INTO pick
   FROM unnest(r.pool) WITH ORDINALITY p(login,pos)
   JOIN campus.lead_load(target) l ON l.login=p.login
   WHERE NOT l.away AND NOT l.on_leave AND p.login IS DISTINCT FROM skip
     AND (r.cap IS NULL OR l.open_leads<r.cap)
   ORDER BY
    CASE WHEN r.method='Load balanced' THEN l.open_leads END,
    CASE WHEN r.method='Load balanced' THEN l.last_assigned END NULLS FIRST,
    CASE WHEN r.method='Round robin' THEN (p.pos-1-coalesce(array_position(r.pool,r.last_assigned),0)
      +cardinality(r.pool)) % cardinality(r.pool) END,
    p.pos
   LIMIT 1;
  IF pick IS NOT NULL THEN
   UPDATE campus.assignment_rules SET last_assigned=pick WHERE school_id=target AND id=r.id;
   RETURN QUERY SELECT pick,r.id,r.hours,'Rule'; RETURN;
  END IF;
  IF r.fallback IS NOT NULL AND r.fallback IS DISTINCT FROM skip
   AND EXISTS(SELECT FROM campus.lead_load(target) l WHERE l.login=r.fallback AND NOT l.away AND NOT l.on_leave) THEN
   RETURN QUERY SELECT r.fallback,r.id,r.hours,'Fallback'; RETURN;
  END IF;
 END LOOP;
 RETURN QUERY SELECT 'staff-'||target,CASE WHEN matched THEN r.id END,
  CASE WHEN matched THEN r.hours ELSE 24 END,'Default';
END $$;
REVOKE ALL ON FUNCTION campus.lead_load(text),campus.pick_owner(text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.pick_owner(text,uuid,text) TO campus_api,campus_worker;

-- New leads get an owner from the rules. Stage tasks run when a lead enters their stage.
CREATE OR REPLACE FUNCTION campus.sync_contact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pick record; agent text; s campus.stage_tasks;
BEGIN
 IF TG_OP='INSERT' THEN
   SELECT * INTO pick FROM campus.pick_owner(NEW.school_id,NEW.id);
   INSERT INTO campus.contacts(school_id,lead,name,phone,owner,deadline)
    VALUES(NEW.school_id,NEW.id,NEW.guardian,NEW.phone,pick.owner,NEW.created+make_interval(hours=>pick.hours))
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
DROP TABLE campus.rules;

-- Applications from the public form become leads straight away, with the same id, so a counsellor
-- owns the family from the start. Admission later moves this same lead to Admitted.
CREATE FUNCTION campus.application_lead() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='INSERT' THEN
  INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,note,stage,profile,created,updated)
  VALUES(NEW.school_id,NEW.id,NEW.student,NEW.guardian,NEW.phone,NEW.grade,'Website',
   'Online application APP-'||NEW.year||'-'||NEW.number,'Applied',
   jsonb_build_object('birthDate',NEW.birth_date::text,'previousSchool',left(NEW.previous_school,120),
    'academicYear',NEW.year::text,'relationship',NEW.relationship,'alternatePhone','','city','',
    'address',NEW.address,'temperature','Warm','campaign','','interests',''),NEW.created,NEW.created)
  ON CONFLICT DO NOTHING;
  IF FOUND THEN
   UPDATE campus.contacts SET email=left(NEW.email,200) WHERE school_id=NEW.school_id AND lead=NEW.id;
   INSERT INTO campus.events(school_id,enquiry_id,actor,action)
    VALUES(NEW.school_id,NEW.id,'staff-'||NEW.school_id,'Online application received');
  END IF;
 ELSIF NEW.status IN ('Rejected','Declined','Withdrawn') AND OLD.status<>NEW.status THEN
  UPDATE campus.enquiries SET stage='Lost',lost_reason='Application '||lower(NEW.status),follow_up=NULL,
    version=version+1,updated=now()
   WHERE school_id=NEW.school_id AND id=NEW.id AND stage NOT IN ('Admitted','Lost');
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.application_lead() FROM PUBLIC;
CREATE TRIGGER application_lead AFTER INSERT OR UPDATE OF status ON campus.applications
 FOR EACH ROW EXECUTE FUNCTION campus.application_lead();

-- Open applications from before this change get their lead now.
INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,note,stage,lost_reason,profile,created,updated)
 SELECT a.school_id,a.id,a.student,a.guardian,a.phone,a.grade,'Website','Online application APP-'||a.year||'-'||a.number,
  CASE WHEN a.status IN ('Rejected','Declined','Withdrawn') THEN 'Lost' ELSE 'Applied' END,
  CASE WHEN a.status IN ('Rejected','Declined','Withdrawn') THEN 'Application '||lower(a.status) ELSE '' END,
  jsonb_build_object('birthDate',a.birth_date::text,'previousSchool',left(a.previous_school,120),
   'academicYear',a.year::text,'relationship',a.relationship,'alternatePhone','','city','',
   'address',a.address,'temperature','Warm','campaign','','interests',''),a.created,a.updated
 FROM campus.applications a
 WHERE a.status<>'Admitted' AND NOT EXISTS(SELECT FROM campus.enquiries e WHERE (e.school_id,e.id)=(a.school_id,a.id));
UPDATE campus.contacts k SET email=left(a.email,200) FROM campus.applications a
 WHERE (k.school_id,k.lead)=(a.school_id,a.id) AND k.email='' AND a.status<>'Admitted';

-- Lets a counsellor mark themselves away, or a CRM manager do it for them.
CREATE FUNCTION campus.set_away(target text, until date) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT (target=campus.user_ctx() OR campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager'])) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 UPDATE campus.memberships SET away_until=until WHERE school_id=campus.school_ctx() AND user_id=target;
 IF NOT FOUND THEN RAISE EXCEPTION 'Unknown member' USING ERRCODE='P0003'; END IF;
END $$;
REVOKE ALL ON FUNCTION campus.set_away(text,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.set_away(text,date) TO campus_api;

-- What the CRM shows about each counsellor's availability.
CREATE FUNCTION campus.crm_availability()
RETURNS TABLE(login text, away_until date, open_leads integer, on_leave boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT l.login,m.away_until,l.open_leads,l.on_leave FROM campus.lead_load(campus.school_ctx()) l
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(campus.school_ctx(),l.login)
 WHERE campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor','Viewer'])
$$;
REVOKE ALL ON FUNCTION campus.crm_availability() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.crm_availability() TO campus_api;
