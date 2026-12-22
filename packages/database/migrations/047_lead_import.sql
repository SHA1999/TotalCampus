-- Uploading and downloading lists of leads, and leads whose class is not known yet.

-- A bare list has no class. One is needed before the family applies or is admitted.
ALTER TABLE campus.enquiries ALTER COLUMN grade DROP NOT NULL;
ALTER TABLE campus.enquiries ADD CONSTRAINT enquiry_class_known
 CHECK(grade IS NOT NULL OR stage NOT IN ('Applied','Admitted'));

CREATE OR REPLACE FUNCTION campus.lead_label(target text, lead_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT student||coalesce(' (Class '||grade||')','') FROM campus.enquiries WHERE school_id=target AND id=lead_id
$$;

-- A lead without a class only matches rules that cover every class.
CREATE FUNCTION campus.rule_grade(grade integer, first integer, last integer) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN grade IS NULL THEN first=1 AND last=12 ELSE grade BETWEEN first AND last END
$$;

-- One row for each uploaded list. The file itself is never stored.
CREATE TABLE campus.lead_imports (
 school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
 file_name text NOT NULL CHECK(length(file_name) BETWEEN 1 AND 160),
 -- Where the school got the list, so it can answer a family that asks.
 origin text NOT NULL CHECK(length(origin) BETWEEN 2 AND 120),
 source text NOT NULL,
 campaign text NOT NULL DEFAULT '' CHECK(length(campaign)<=80),
 total integer NOT NULL CHECK(total>0),
 saved integer NOT NULL CHECK(saved>=0),
 created_by text NOT NULL,
 created timestamptz NOT NULL DEFAULT now(),
 undone timestamptz, undone_by text, removed integer CHECK(removed>=0),
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,created_by) REFERENCES campus.memberships,
 FOREIGN KEY(school_id,undone_by) REFERENCES campus.memberships
);
CREATE INDEX lead_import_recent ON campus.lead_imports(school_id,created DESC);
ALTER TABLE campus.lead_imports ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.lead_imports FORCE ROW LEVEL SECURITY;
CREATE POLICY manager_read ON campus.lead_imports FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager']));
GRANT SELECT ON campus.lead_imports TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.lead_imports
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

ALTER TABLE campus.enquiries ADD COLUMN import_id uuid,
 ADD FOREIGN KEY(school_id,import_id) REFERENCES campus.lead_imports;
CREATE INDEX enquiry_import ON campus.enquiries(school_id,import_id) WHERE import_id IS NOT NULL;

-- Undo deletes leads. Without these, each delete reads whole tables to check what points at the lead.
CREATE INDEX event_lead ON campus.events(school_id,enquiry_id);
CREATE INDEX task_lead ON campus.tasks(school_id,lead);
CREATE INDEX deal_lead ON campus.deals(school_id,lead);
CREATE INDEX alert_lead ON campus.staff_alerts(school_id,lead) WHERE lead IS NOT NULL;
CREATE INDEX media_lead ON campus.media(school_id,lead);

-- Set only inside save_lead_import(), for its transaction: 'quiet', or 'automate' to start
-- sequences and stage tasks. Empty everywhere else.
CREATE FUNCTION campus.lead_import_mode() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT coalesce(current_setting('tc.lead_import',true),'') $$;

CREATE OR REPLACE FUNCTION campus.pick_owner(target text, lead_id uuid, skip text DEFAULT NULL)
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
   AND campus.rule_grade(e.grade,x.grade_from,x.grade_to)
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

CREATE OR REPLACE FUNCTION campus.sync_contact() RETURNS trigger LANGUAGE plpgsql AS $$
DECLARE pick record; agent text; s campus.stage_tasks;
BEGIN
 -- save_lead_import() writes the contacts, owners and tasks of a whole list in one go.
 IF TG_OP='INSERT' AND campus.lead_import_mode()<>'' THEN RETURN NEW; END IF;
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

CREATE OR REPLACE FUNCTION campus.alert_on_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 -- An uploaded list raises one alert for each owner instead.
 IF campus.lead_import_mode()<>'' THEN RETURN NULL; END IF;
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

CREATE OR REPLACE FUNCTION campus.sequence_enrol() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.lead_import_mode()='quiet' THEN RETURN NULL; END IF;
 IF TG_OP='UPDATE' AND OLD.stage=NEW.stage THEN RETURN NULL; END IF;
 IF NEW.stage IN ('Admitted','Lost') THEN
  UPDATE campus.sequence_runs SET status='Stopped',reason='Lead '||lower(NEW.stage)
   WHERE school_id=NEW.school_id AND lead=NEW.id AND status='Active';
  RETURN NULL;
 END IF;
 INSERT INTO campus.sequence_runs(school_id,sequence_id,lead,due)
 SELECT s.school_id,s.id,NEW.id,now()+make_interval(days=>coalesce((s.steps->0->>'days')::int,0))
 FROM campus.sequences s
 WHERE s.school_id=NEW.school_id AND s.active AND s.stage=NEW.stage
  AND (cardinality(s.sources)=0 OR NEW.source=ANY(s.sources))
 ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;

-- Saves a checked list as leads in New. The caller has cleaned the rows and left repeats out.
-- Everything is written in whole sets, and the team's workload is counted once instead of once for
-- each lead, so a long list costs little more than a short one. Owners follow the same order as
-- pick_owner(): the family's counsellor, then the first matching rule, its backup, the administrator.
CREATE FUNCTION campus.save_lead_import(list jsonb, leads jsonb) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 target text := campus.school_ctx(); me text := campus.user_ctx();
 batch uuid := (list->>'id')::uuid; fixed text := nullif(list->>'owner','');
 due timestamptz := now()+make_interval(days=>(list->>'replyDays')::int);
 local timestamp := now() AT TIME ZONE 'Asia/Kolkata';
 logins text[]; loads int[]; ready boolean[]; lasts timestamptz[];
 r campus.assignment_rules; e record; pick text; why text; idx int; prev text;
 -- The rule for each class, with 0 for not known, and who each rule chose last.
 rules jsonb := '{}'; turns jsonb := '{}'; families jsonb := '{}';
 owners jsonb := '[]'; plan jsonb[] := '{}'; n integer;
BEGIN
 IF target IS NULL OR NOT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager']) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF jsonb_array_length(leads)>1000 THEN RAISE EXCEPTION 'Too many leads' USING ERRCODE='22023'; END IF;
 PERFORM set_config('tc.lead_import',CASE WHEN (list->>'automate')::boolean THEN 'automate' ELSE 'quiet' END,true);

 SELECT array_agg(l.login),array_agg(l.open_leads),array_agg(NOT l.away AND NOT l.on_leave),array_agg(l.last_assigned)
  INTO logins,loads,ready,lasts FROM campus.lead_load(target) l;
 IF fixed IS NOT NULL AND NOT fixed=ANY(logins) THEN
  RAISE EXCEPTION 'Unknown owner' USING ERRCODE='22023';
 END IF;
 IF fixed IS NULL THEN
  SELECT coalesce(jsonb_object_agg(f.phone,f.owner),'{}') INTO families FROM (
   SELECT DISTINCT ON (k.phone) k.phone,k.owner FROM campus.contacts k
    JOIN campus.enquiries o ON (o.school_id,o.id)=(k.school_id,k.lead)
    WHERE k.school_id=target AND k.phone<>'' AND k.phone=ANY(SELECT x->>'phone' FROM jsonb_array_elements(leads) x)
     AND o.stage<>'Lost' AND k.owner<>'staff-'||target AND ready[array_position(logins,k.owner)]
    ORDER BY k.phone,o.created DESC) f;
  FOR e IN SELECT DISTINCT coalesce((x->>'grade')::int,0) AS grade FROM jsonb_array_elements(leads) x ORDER BY 1 LOOP
   SELECT * INTO r FROM campus.assignment_rules x WHERE x.school_id=target AND x.active
    AND (cardinality(x.sources)=0 OR list->>'source'=ANY(x.sources))
    AND campus.rule_grade(nullif(e.grade,0),x.grade_from,x.grade_to)
    AND (x.campaign='' OR position(lower(x.campaign) IN lower(list->>'campaign'))>0)
    AND (cardinality(x.days)=0 OR extract(isodow FROM local)::int=ANY(x.days))
    AND extract(hour FROM local)::int>=x.hour_from AND extract(hour FROM local)::int<x.hour_to
    ORDER BY x.priority,x.name,x.id LIMIT 1 FOR UPDATE;
   IF FOUND THEN rules := rules||jsonb_build_object(e.grade::text,to_jsonb(r)); END IF;
  END LOOP;
 END IF;

 FOR e IN SELECT x->>'id' AS id,x->>'phone' AS phone,coalesce(x->>'grade','0') AS grade
  FROM jsonb_array_elements(leads) WITH ORDINALITY t(x,pos) ORDER BY pos LOOP
  pick := NULL; why := 'Default'; r := NULL;
  IF fixed IS NOT NULL THEN pick := fixed; why := 'Manual';
  ELSIF e.phone<>'' AND families ? e.phone THEN pick := families->>e.phone; why := 'Family';
  ELSIF rules ? e.grade THEN
   r := jsonb_populate_record(NULL::campus.assignment_rules,rules->e.grade);
   prev := coalesce(turns->>r.id::text,r.last_assigned);
   SELECT p.login INTO pick
    FROM unnest(r.pool) WITH ORDINALITY p(login,pos)
    JOIN unnest(logins,loads,ready,lasts) l(login,load,ready,last) ON l.login=p.login
    WHERE l.ready AND (r.cap IS NULL OR l.load<r.cap)
    ORDER BY
     CASE WHEN r.method='Load balanced' THEN l.load END,
     CASE WHEN r.method='Load balanced' THEN l.last END NULLS FIRST,
     CASE WHEN r.method='Round robin' THEN (p.pos-1-coalesce(array_position(r.pool,prev),0)
       +cardinality(r.pool)) % cardinality(r.pool) END,
     p.pos LIMIT 1;
   IF pick IS NOT NULL THEN
    why := 'Rule';
    turns := turns||jsonb_build_object(r.id::text,pick);
   ELSIF r.fallback IS NOT NULL AND ready[array_position(logins,r.fallback)] THEN
    pick := r.fallback; why := 'Fallback';
   END IF;
  END IF;
  pick := coalesce(pick,'staff-'||target);
  idx := array_position(logins,pick);
  IF idx IS NOT NULL THEN loads[idx] := loads[idx]+1; lasts[idx] := clock_timestamp(); END IF;
  -- Brothers and sisters in the same list share one counsellor.
  IF e.phone<>'' AND pick<>'staff-'||target THEN families := families||jsonb_build_object(e.phone,pick); END IF;
  plan := plan||jsonb_build_object('id',e.id,'owner',pick,'rule',r.id,'why',why);
 END LOOP;
 owners := to_jsonb(plan);

 INSERT INTO campus.lead_imports(school_id,id,file_name,origin,source,campaign,total,saved,created_by)
  VALUES(target,batch,list->>'fileName',list->>'origin',list->>'source',list->>'campaign',
   (list->>'total')::int,jsonb_array_length(leads),me);
 INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,note,stage,profile,import_id)
  SELECT target,x.id,x.student,x.guardian,x.phone,x.grade,list->>'source',x.note,'New',
   jsonb_build_object('birthDate','','previousSchool','','academicYear','','relationship','','alternatePhone','',
    'city','','address','','temperature','Unrated','campaign',list->>'campaign','interests',''),batch
  FROM jsonb_to_recordset(leads) x(id uuid,student text,guardian text,phone text,grade int,note text);
 GET DIAGNOSTICS n = ROW_COUNT;
 -- Marked as escalated already, so a long list never sets off hundreds of overdue alerts on one day.
 INSERT INTO campus.contacts(school_id,lead,name,phone,email,owner,deadline,escalated)
  SELECT target,x.id,x.guardian,x.phone,x.email,o.owner,due,now()
  FROM jsonb_to_recordset(leads) x(id uuid,guardian text,phone text,email text)
  JOIN jsonb_to_recordset(owners) o(id uuid,owner text) ON o.id=x.id;
 INSERT INTO campus.assignment_log(school_id,lead,owner,rule_id,reason,actor)
  SELECT target,o.id,o.owner,o.rule,o.why,me FROM jsonb_to_recordset(owners) o(id uuid,owner text,rule uuid,why text);
 INSERT INTO campus.events(school_id,enquiry_id,actor,action)
  SELECT target,o.id,me,left('Uploaded from '||(list->>'origin'),200) FROM jsonb_to_recordset(owners) o(id uuid);
 IF (list->>'automate')::boolean THEN
  INSERT INTO campus.tasks(school_id,lead,owner,title,priority,due)
   SELECT target,o.id,o.owner,s.title,s.priority,local::date+s.due_days
   FROM jsonb_to_recordset(owners) o(id uuid,owner text) CROSS JOIN campus.stage_tasks s
   WHERE s.school_id=target AND s.active AND s.stage='New'
    AND (cardinality(s.sources)=0 OR list->>'source'=ANY(s.sources));
 END IF;
 UPDATE campus.assignment_rules a SET last_assigned=t.value FROM jsonb_each_text(turns) t
  WHERE a.school_id=target AND a.id=t.key::uuid;
 PERFORM campus.alert_staff(target,o.owner,'Assigned',NULL,
   o.n||CASE WHEN o.n=1 THEN ' new lead' ELSE ' new leads' END||' for you from '||(list->>'origin'))
  FROM (SELECT x->>'owner' AS owner,count(*) AS n FROM jsonb_array_elements(owners) x GROUP BY 1) o
  WHERE o.owner<>me;
 PERFORM set_config('tc.lead_import','',true);
 RETURN n;
END $$;

-- Takes back a list uploaded by mistake, for seven days. Leads somebody has worked on stay.
CREATE FUNCTION campus.undo_lead_import(batch uuid) RETURNS TABLE(removed integer, kept integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target text := campus.school_ctx(); i campus.lead_imports; ids uuid[]; whole integer;
BEGIN
 IF target IS NULL OR NOT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager']) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO i FROM campus.lead_imports WHERE school_id=target AND id=batch FOR UPDATE;
 IF i.id IS NULL THEN RAISE EXCEPTION 'Unknown upload' USING ERRCODE='P0002'; END IF;
 IF i.undone IS NOT NULL OR i.created<now()-interval '7 days' THEN
  RAISE EXCEPTION 'Too late' USING ERRCODE='P0001';
 END IF;
 PERFORM 1 FROM campus.enquiries e WHERE e.school_id=target AND e.import_id=batch ORDER BY e.id FOR UPDATE;
 GET DIAGNOSTICS whole = ROW_COUNT;
 SELECT coalesce(array_agg(e.id),'{}') INTO ids
  FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
  WHERE e.school_id=target AND e.import_id=batch AND e.stage='New' AND e.version=1 AND c.revision=1
   AND c.responded IS NULL AND c.org IS NULL AND NOT c.opted AND NOT c.consent
   AND NOT EXISTS(SELECT FROM campus.interactions x WHERE x.school_id=target AND x.lead=e.id)
   AND NOT EXISTS(SELECT FROM campus.media x WHERE x.school_id=target AND x.lead=e.id)
   AND NOT EXISTS(SELECT FROM campus.deals x WHERE x.school_id=target AND x.lead=e.id)
   AND NOT EXISTS(SELECT FROM campus.visits x WHERE x.school_id=target AND x.lead=e.id)
   AND NOT EXISTS(SELECT FROM campus.photos x WHERE x.school_id=target AND (x.lead=e.id OR x.contact_id=c.id))
   AND NOT EXISTS(SELECT FROM campus.onboardings x WHERE x.school_id=target AND x.lead_id=e.id)
   -- Tasks from the stage automation go with the lead. Any other task is somebody's work.
   AND NOT EXISTS(SELECT FROM campus.tasks x WHERE x.school_id=target AND x.lead=e.id AND (x.done OR NOT EXISTS(
     SELECT FROM campus.stage_tasks s WHERE s.school_id=target AND s.stage='New' AND s.title=x.title)))
   -- The upload writes one history entry. More means somebody did something.
   AND (SELECT count(*) FROM campus.events x WHERE x.school_id=target AND x.enquiry_id=e.id)=1;
 DELETE FROM campus.activity WHERE school_id=target AND event_id IN
  (SELECT id FROM campus.events WHERE school_id=target AND enquiry_id=ANY(ids));
 DELETE FROM campus.events WHERE school_id=target AND enquiry_id=ANY(ids);
 DELETE FROM campus.staff_alerts WHERE school_id=target AND lead=ANY(ids);
 DELETE FROM campus.assignment_log WHERE school_id=target AND lead=ANY(ids);
 DELETE FROM campus.sequence_runs WHERE school_id=target AND lead=ANY(ids);
 DELETE FROM campus.tasks WHERE school_id=target AND lead=ANY(ids);
 DELETE FROM campus.contacts WHERE school_id=target AND lead=ANY(ids);
 DELETE FROM campus.enquiries WHERE school_id=target AND id=ANY(ids);
 UPDATE campus.lead_imports x SET undone=now(),undone_by=campus.user_ctx(),removed=cardinality(ids)
  WHERE x.school_id=target AND x.id=batch;
 RETURN QUERY SELECT cardinality(ids),whole-cardinality(ids);
END $$;

-- Every download of family contact details is written to the audit log.
CREATE FUNCTION campus.log_lead_download(leads integer, filters text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.school_ctx() IS NULL OR NOT campus.has_role(ARRAY['Admin','CRM Admin']) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,detail)
 VALUES(campus.school_ctx(),campus.user_ctx(),'Record','Downloaded','enquiries',
  jsonb_build_object('leads',leads,'filters',left(filters,200)));
END $$;

REVOKE ALL ON FUNCTION campus.save_lead_import(jsonb,jsonb),campus.undo_lead_import(uuid),
 campus.log_lead_download(integer,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.save_lead_import(jsonb,jsonb),campus.undo_lead_import(uuid),
 campus.log_lead_download(integer,text) TO campus_api;
