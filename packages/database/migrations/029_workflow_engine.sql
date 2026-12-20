-- A reusable, event-driven workflow engine: definitions, instances, an event inbox, background jobs and timers,
-- manual checkpoints and an append-only history. Upstream reference: Frappe Workflow (states, transitions,
-- allowed roles, conditions). Timers, retries and history are added here. See docs/admission-onboarding.md.

-- Automated steps run as a named member of each school, so row security and the audit log apply to them.
-- It has no password and cannot sign in with one.
CREATE FUNCTION campus.create_automation_member() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.memberships(school_id,user_id,display_name,access_role,profiles)
 VALUES(NEW.id,'automation','Automation','Admin',ARRAY['Admin']) ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.create_automation_member() FROM PUBLIC;
CREATE TRIGGER create_automation_member AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.create_automation_member();
INSERT INTO campus.memberships(school_id,user_id,display_name,access_role,profiles)
 SELECT id,'automation','Automation','Admin',ARRAY['Admin'] FROM campus.schools ON CONFLICT DO NOTHING;
-- Nobody can give the automation member a password or change its role through the staff editor.
CREATE FUNCTION campus.guard_automation_member() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.user_id='automation' AND (NEW.password_hash IS NOT NULL OR NEW.access_role<>'Admin' OR NOT NEW.active
   OR NEW.profiles IS DISTINCT FROM ARRAY['Admin']) THEN
  RAISE EXCEPTION 'The automation member cannot be changed' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER guard_automation_member BEFORE UPDATE ON campus.memberships
 FOR EACH ROW EXECUTE FUNCTION campus.guard_automation_member();

-- A versioned definition. Instances keep the version they started with.
CREATE TABLE campus.workflow_definitions (
  school_id text NOT NULL REFERENCES campus.schools,
  key text NOT NULL CHECK(key ~ '^[a-z][a-z0-9-]{2,40}$'),
  version integer NOT NULL CHECK(version>0),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  definition jsonb NOT NULL CHECK(jsonb_typeof(definition)='object'),
  -- Who can see instances, and who can retry, pause, move or cancel them.
  readers text[] NOT NULL CHECK(cardinality(readers)>0),
  managers text[] NOT NULL CHECK(cardinality(managers)>0),
  active boolean NOT NULL DEFAULT true,
  actor text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,key,version),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE UNIQUE INDEX one_active_definition ON campus.workflow_definitions(school_id,key) WHERE active;

CREATE TABLE campus.workflow_instances (
  school_id text NOT NULL, id uuid NOT NULL,
  workflow text NOT NULL, workflow_version integer NOT NULL,
  -- What the workflow is about, for example an onboarding case.
  subject_kind text NOT NULL CHECK(length(subject_kind) BETWEEN 2 AND 40),
  subject_id uuid NOT NULL,
  state text NOT NULL CHECK(length(state) BETWEEN 2 AND 40),
  status text NOT NULL DEFAULT 'Running' CHECK(status IN ('Running','Waiting','Paused','Failed','Completed','Cancelled')),
  -- Facts that transition conditions read, such as the fee due.
  facts jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(facts)='object'),
  -- Counts entries into states, so timers from an earlier visit are skipped.
  entry integer NOT NULL DEFAULT 1 CHECK(entry>0),
  state_since timestamptz NOT NULL DEFAULT now(),
  sla_due timestamptz,
  escalated boolean NOT NULL DEFAULT false,
  readers text[] NOT NULL, managers text[] NOT NULL,
  error text NOT NULL DEFAULT '' CHECK(length(error)<=300),
  version integer NOT NULL DEFAULT 1,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  completed timestamptz,
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,workflow,subject_id),
  FOREIGN KEY(school_id,workflow,workflow_version) REFERENCES campus.workflow_definitions
);
CREATE INDEX workflow_queue ON campus.workflow_instances(school_id,workflow,state,status);
CREATE INDEX workflow_sla ON campus.workflow_instances(school_id,sla_due) WHERE sla_due IS NOT NULL AND NOT escalated;

-- The inbox. Written in the same transaction as the change that caused it.
CREATE TABLE campus.workflow_events (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL DEFAULT gen_random_uuid(),
  workflow text NOT NULL,
  kind text NOT NULL CHECK(kind ~ '^[a-z]+\.[a-z.]+$' AND length(kind)<=60),
  subject_id uuid NOT NULL,
  payload jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(payload)='object' AND pg_column_size(payload)<=4096),
  -- One event per cause, so a repeated save or a replayed callback is handled once.
  dedupe text NOT NULL CHECK(length(dedupe) BETWEEN 3 AND 200),
  actor text,
  created timestamptz NOT NULL DEFAULT now(),
  processed timestamptz,
  outcome text NOT NULL DEFAULT '' CHECK(length(outcome)<=200),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,dedupe)
);
CREATE INDEX pending_workflow_events ON campus.workflow_events(school_id,created) WHERE processed IS NULL;

-- Actions and timers. A job belongs to one entry into one state.
CREATE TABLE campus.workflow_jobs (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL,
  key text NOT NULL CHECK(length(key) BETWEEN 3 AND 120),
  action text NOT NULL CHECK(action ~ '^[a-z]+\.[a-zA-Z.]+$' AND length(action)<=60),
  args jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(args)='object'),
  state text NOT NULL, entry integer NOT NULL,
  run_at timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0 CHECK(attempts>=0),
  max_attempts integer NOT NULL DEFAULT 5 CHECK(max_attempts BETWEEN 1 AND 20),
  status text NOT NULL DEFAULT 'Queued' CHECK(status IN ('Queued','Done','Failed','Skipped')),
  last_error text NOT NULL DEFAULT '' CHECK(length(last_error)<=300),
  created timestamptz NOT NULL DEFAULT now(), finished timestamptz,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,instance_id,key),
  FOREIGN KEY(school_id,instance_id) REFERENCES campus.workflow_instances
);
CREATE INDEX due_workflow_jobs ON campus.workflow_jobs(school_id,run_at) WHERE status='Queued';

-- Append-only: every transition, action, message, decision, payment event, error and manual step.
CREATE TABLE campus.workflow_history (
  school_id text NOT NULL, id bigint GENERATED ALWAYS AS IDENTITY,
  instance_id uuid NOT NULL,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  kind text NOT NULL CHECK(kind IN ('Transition','Action','Message','Check','Decision','Payment','Error','Manual','Timer','Escalation')),
  state text NOT NULL,
  to_state text,
  actor text,
  summary text NOT NULL CHECK(length(summary) BETWEEN 1 AND 300),
  detail jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(detail)='object' AND pg_column_size(detail)<=4096),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,instance_id) REFERENCES campus.workflow_instances,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX workflow_timeline ON campus.workflow_history(school_id,instance_id,id);

-- A manual checkpoint or an escalation for people with one of the roles.
CREATE TABLE campus.workflow_tasks (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  instance_id uuid NOT NULL,
  state text NOT NULL, entry integer NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Approval','Escalation','Intervention')),
  title text NOT NULL CHECK(length(title) BETWEEN 3 AND 160),
  roles text[] NOT NULL CHECK(cardinality(roles)>0),
  due timestamptz,
  status text NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Done','Cancelled')),
  outcome text NOT NULL DEFAULT '' CHECK(length(outcome)<=200),
  actor text,
  created timestamptz NOT NULL DEFAULT now(), closed timestamptz,
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,instance_id,state,entry,kind),
  FOREIGN KEY(school_id,instance_id) REFERENCES campus.workflow_instances,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX open_workflow_tasks ON campus.workflow_tasks(school_id,status,due) WHERE status='Open';

CREATE FUNCTION campus.staff_session() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx()
   AND active AND NOT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student'])
$$;
REVOKE ALL ON FUNCTION campus.staff_session() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.staff_session() TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['workflow_definitions','workflow_instances','workflow_events','workflow_jobs',
   'workflow_history','workflow_tasks'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
END $$;
CREATE POLICY definition_read ON campus.workflow_definitions FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.staff_session()));
CREATE POLICY definition_write ON campus.workflow_definitions TO campus_api
 USING (school_id=campus.school_ctx() AND campus.has_role(managers))
 WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(managers) AND actor=campus.user_ctx());
CREATE POLICY instance_read ON campus.workflow_instances FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.has_role(readers));
-- Staff with reader roles may start an instance and move it through their own steps.
-- The domain layer decides which steps need a manager role.
CREATE POLICY instance_write ON campus.workflow_instances FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(readers) AND (SELECT campus.staff_session()));
CREATE POLICY instance_update ON campus.workflow_instances FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.has_role(readers) AND (SELECT campus.staff_session()))
 WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(readers));
CREATE POLICY event_read ON campus.workflow_events FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.staff_session()));
CREATE POLICY event_write ON campus.workflow_events FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.staff_session()));
CREATE POLICY event_process ON campus.workflow_events FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.user_ctx()='automation')
 WITH CHECK (school_id=campus.school_ctx());
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['workflow_jobs','workflow_history','workflow_tasks'] LOOP
  EXECUTE format('CREATE POLICY instance_scope ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.workflow_instances i
      WHERE (i.school_id,i.id)=(%I.school_id,%I.instance_id)))',t,t,t);
  EXECUTE format('CREATE POLICY instance_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.staff_session()) AND EXISTS(SELECT FROM campus.workflow_instances i
      WHERE (i.school_id,i.id)=(%I.school_id,%I.instance_id)))',t,t,t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['workflow_jobs','workflow_tasks'] LOOP
  EXECUTE format('CREATE POLICY instance_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.staff_session()) AND EXISTS(SELECT FROM campus.workflow_instances i
      WHERE (i.school_id,i.id)=(%I.school_id,%I.instance_id))) WITH CHECK (school_id=campus.school_ctx())',t,t,t);
 END LOOP;
END $$;
-- History is written by the person or the automation in context.
-- Staff record their own steps. The automation member records events on behalf of whoever raised them.
CREATE POLICY own_history ON campus.workflow_history AS RESTRICTIVE FOR INSERT TO campus_api
 WITH CHECK (actor IS NULL OR actor=campus.user_ctx() OR campus.user_ctx()='automation');

GRANT SELECT ON campus.workflow_definitions,campus.workflow_instances,campus.workflow_events,campus.workflow_jobs,
 campus.workflow_history,campus.workflow_tasks TO campus_api;
GRANT INSERT(school_id,key,version,name,definition,readers,managers,active,actor),UPDATE(active)
 ON campus.workflow_definitions TO campus_api;
GRANT INSERT(school_id,id,workflow,workflow_version,subject_kind,subject_id,state,status,facts,state_since,sla_due,
 readers,managers),
 UPDATE(state,status,facts,entry,state_since,sla_due,escalated,error,version,updated,completed)
 ON campus.workflow_instances TO campus_api;
GRANT INSERT(school_id,workflow,kind,subject_id,payload,dedupe,actor),UPDATE(processed,outcome)
 ON campus.workflow_events TO campus_api;
GRANT INSERT(school_id,instance_id,key,action,args,state,entry,run_at,max_attempts),
 UPDATE(run_at,attempts,status,last_error,finished) ON campus.workflow_jobs TO campus_api;
-- No update or delete: history is append-only.
GRANT INSERT(school_id,instance_id,kind,state,to_state,actor,summary,detail) ON campus.workflow_history TO campus_api;
GRANT INSERT(school_id,instance_id,state,entry,kind,title,roles,due),UPDATE(status,outcome,actor,closed)
 ON campus.workflow_tasks TO campus_api;

-- Raises an event for a workflow from any transaction, including triggers and public steps.
-- A repeated cause is ignored.
CREATE FUNCTION campus.raise_workflow_event(target text,flow text,event_kind text,subject uuid,data jsonb,key text)
RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE added integer;
BEGIN
 INSERT INTO campus.workflow_events(school_id,workflow,kind,subject_id,payload,dedupe,actor)
 VALUES(target,flow,event_kind,subject,coalesce(data,'{}'),key,
   CASE WHEN campus.school_ctx()=target THEN campus.user_ctx() END)
 ON CONFLICT(school_id,dedupe) DO NOTHING;
 GET DIAGNOSTICS added = ROW_COUNT;
 RETURN added>0;
END $$;
REVOKE ALL ON FUNCTION campus.raise_workflow_event(text,text,text,uuid,jsonb,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.raise_workflow_event(text,text,text,uuid,jsonb,text) TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['workflow_definitions','workflow_tasks'] LOOP
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.%I
   FOR EACH ROW EXECUTE FUNCTION campus.audit_change()', t);
 END LOOP;
END $$;
