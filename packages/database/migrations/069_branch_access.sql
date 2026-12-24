-- The branches that a staff member works at. Somebody without a row here works at every branch, so a
-- school that never limits anyone has nothing to set up. An administrator always sees the whole school.
CREATE TABLE campus.staff_branches (
  school_id text NOT NULL,
  login text NOT NULL,
  branch_id uuid NOT NULL,
  PRIMARY KEY(school_id,login,branch_id),
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships(school_id,user_id),
  FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches
);
ALTER TABLE campus.staff_branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.staff_branches FORCE ROW LEVEL SECURITY;
CREATE POLICY admin_access ON campus.staff_branches TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])));
GRANT SELECT,INSERT,DELETE ON campus.staff_branches TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR DELETE ON campus.staff_branches
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- Null means every branch.
CREATE FUNCTION campus.works_at(target text, who text) RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT array_agg(b.branch_id) FROM campus.staff_branches b
  JOIN campus.memberships m ON (m.school_id,m.user_id)=(b.school_id,b.login)
  WHERE b.school_id=target AND b.login=who AND NOT 'Admin'=ANY(coalesce(m.profiles,ARRAY[m.access_role]))
$$;
CREATE FUNCTION campus.my_branches() RETURNS uuid[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS
$$ SELECT campus.works_at(campus.school_ctx(),campus.user_ctx()) $$;
-- Whether a colleague can open a lead. A lead whose branch is not chosen yet is open to everybody.
CREATE FUNCTION campus.opens_lead(who text, lead_id uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT campus.works_at(e.school_id,who) IS NULL OR e.branch_id IS NULL OR e.branch_id=ANY(campus.works_at(e.school_id,who))
  FROM campus.enquiries e WHERE e.school_id=campus.school_ctx() AND e.id=lead_id
$$;

-- What a limited person may open. Only asked for people who are limited.
CREATE FUNCTION campus.my_enrolments() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.id FROM campus.annual_enrolments a WHERE a.school_id=campus.school_ctx() AND a.branch_id=ANY(campus.my_branches())
$$;
CREATE FUNCTION campus.my_students() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.student_id FROM campus.annual_enrolments a WHERE a.school_id=campus.school_ctx() AND a.branch_id=ANY(campus.my_branches())
$$;
CREATE FUNCTION campus.my_sections() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id FROM campus.sections s WHERE s.school_id=campus.school_ctx() AND s.branch_id=ANY(campus.my_branches())
$$;
CREATE FUNCTION campus.sees_student(pupil uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS
$$ SELECT campus.my_branches() IS NULL OR pupil IN (SELECT campus.my_students()) $$;
-- A guardian who is not linked to a child yet was just added by somebody.
CREATE FUNCTION campus.sees_guardian(who uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT count(*)=0 OR coalesce(bool_or(l.student_id IN (SELECT campus.my_students())),false)
  FROM campus.student_guardians l WHERE l.school_id=campus.school_ctx() AND l.guardian_id=who
$$;
REVOKE ALL ON FUNCTION campus.works_at(text,text),campus.my_branches(),campus.opens_lead(text,uuid),campus.my_enrolments(),
 campus.my_students(),campus.my_sections(),campus.sees_student(uuid),campus.sees_guardian(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.my_branches(),campus.opens_lead(text,uuid),campus.my_enrolments(),
 campus.my_students(),campus.my_sections(),campus.sees_student(uuid),campus.sees_guardian(uuid) TO campus_api;

DO $$
DECLARE r record; t text;
BEGIN
 -- Records that name their branch. A lead or application without one waits for somebody to choose.
 FOREACH t IN ARRAY ARRAY['enquiries','applications','sections','annual_enrolments'] LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR branch_id IS NULL OR branch_id=ANY((SELECT campus.my_branches())::uuid[]))',t);
 END LOOP;
 -- Everything about a lead follows the lead.
 FOR r IN SELECT * FROM (VALUES ('contacts','lead'),('deals','lead'),('tasks','lead'),('interactions','lead'),
   ('media','lead'),('visits','lead'),('sequence_runs','lead'),('assignment_log','lead'),('staff_alerts','lead'),
   ('lead_messages','lead_id'),('onboardings','lead_id'),('events','enquiry_id'),('enrolments','enquiry_id')) x(name,col) LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%1$I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR %2$I IS NULL OR EXISTS(SELECT FROM campus.enquiries e
    WHERE (e.school_id,e.id)=(%1$I.school_id,%1$I.%2$I)))',r.name,r.col);
 END LOOP;
 FOR r IN SELECT * FROM (VALUES ('application_events','application_id','applications'),
   ('onboarding_documents','onboarding_id','onboardings'),('onboarding_checks','onboarding_id','onboardings'),
   ('invoices','enrolment_id','enrolments')) x(name,col,parent) LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%1$I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR EXISTS(SELECT FROM campus.%3$I x
    WHERE (x.school_id,x.id)=(%1$I.school_id,%1$I.%2$I)))',r.name,r.col,r.parent);
 END LOOP;
 -- Everything about a student follows the branch they study at.
 FOR r IN SELECT * FROM (VALUES ('placements','enrolment_id','my_enrolments'),('academic_events','enrolment_id','my_enrolments'),
   ('attendance_marks','enrolment_id','my_enrolments'),('exam_marks','enrolment_id','my_enrolments'),
   ('report_cards','enrolment_id','my_enrolments'),('student_leave','enrolment_id','my_enrolments'),
   ('fee_bills','enrolment_id','my_enrolments'),('learning_submissions','enrolment_id','my_enrolments'),
   ('learning_attempts','enrolment_id','my_enrolments'),('students','id','my_students'),
   ('student_guardians','student_id','my_students'),('student_record_events','student_id','my_students'),
   ('certificates','student_id','my_students'),('student_withdrawals','student_id','my_students'),
   ('attendance_registers','section_id','my_sections'),('mark_sheets','section_id','my_sections'),
   ('learning_work','section_id','my_sections'),('learning_posts','section_id','my_sections')) x(name,col,mine) LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%1$I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR %2$I IS NULL OR %2$I IN (SELECT campus.%3$I()))',r.name,r.col,r.mine);
 END LOOP;
END $$;
CREATE POLICY own_branches ON campus.guardians AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR campus.sees_guardian(id));

-- These functions read past row security, so each one asks about the branch itself. Every change
-- must apply exactly once, or the migration stops.
DO $$
DECLARE r record; body text; changed text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('student_record_details','AND s.id=student','AND s.id=student AND campus.sees_student(s.id)'),
  ('student_record_birth_date','AND id=student','AND id=student AND campus.sees_student(id)'),
  ('messageable_students','AND campus.staff_member()','AND campus.staff_member() AND ((SELECT campus.my_branches()) IS NULL OR s.id IN (SELECT campus.my_students()))'),
  ('thread_side','WHEN campus.staff_member() AND','WHEN campus.staff_member() AND campus.sees_student(t.student_id) AND'),
  ('returning_matches','AND a.id=app','AND a.id=app AND ((SELECT campus.my_branches()) IS NULL OR s.id IN (SELECT campus.my_students()))'),
  ('course_learners','(c.school_id,w.student)','(c.school_id,w.student) AND ((SELECT campus.my_branches()) IS NULL OR s.id IN (SELECT campus.my_students()))'),
  ('photo_links','SELECT u.* FROM pupils u,me WHERE me.roster OR','SELECT u.* FROM pupils u,me WHERE (me.roster AND ((SELECT campus.my_branches()) IS NULL OR u.student IN (SELECT campus.my_students()))) OR'),
  ('photo_links','WHERE me.crm AND c.school_id=me.school','WHERE me.crm AND c.school_id=me.school AND ((SELECT campus.my_branches()) IS NULL OR c.lead IS NULL OR campus.opens_lead(me.login,c.lead))'),
  ('photo_target','WHEN ''student'' THEN EXISTS(SELECT FROM campus.students WHERE school_id=school AND id=ref::uuid)','WHEN ''student'' THEN EXISTS(SELECT FROM campus.students WHERE school_id=school AND id=ref::uuid AND campus.sees_student(id))'),
  ('photo_target','WHEN ''lead'' THEN EXISTS(SELECT FROM campus.enquiries WHERE school_id=school AND id=ref::uuid)','WHEN ''lead'' THEN EXISTS(SELECT FROM campus.enquiries WHERE school_id=school AND id=ref::uuid AND campus.opens_lead(me,id))'),
  ('lead_twin','CASE WHEN c.owner=campus.user_ctx() OR campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'',''Counsellor'',''Viewer''])','CASE WHEN campus.opens_lead(campus.user_ctx(),e.id) AND (c.owner=campus.user_ctx() OR campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'',''Counsellor'',''Viewer'']))'),
  -- A repeat enquiry settles the branch only where the owner of the lead can still open it.
  ('capture_lead','AND e.branch_id IS NULL','AND e.branch_id IS NULL AND campus.takes_lead(target,who,(data->>''branch'')::uuid)'),
  -- A new lead goes to somebody who works at its branch.
  ('pick_owner','AND k.owner<>''staff-''||target','AND campus.takes_lead(target,k.owner,e.branch_id) AND k.owner<>''staff-''||target'),
  ('pick_owner','AND p.login IS DISTINCT FROM skip','AND p.login IS DISTINCT FROM skip AND campus.takes_lead(target,p.login,e.branch_id)'),
  ('pick_owner','AND r.fallback IS DISTINCT FROM skip','AND r.fallback IS DISTINCT FROM skip AND campus.takes_lead(target,r.fallback,e.branch_id)')
 ) x(name,old,new) LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p WHERE p.pronamespace='campus'::regnamespace AND p.proname=r.name;
  changed := replace(body,r.old,r.new);
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN RAISE EXCEPTION 'Cannot update %',r.name; END IF;
  EXECUTE changed;
 END LOOP;
END $$;
CREATE FUNCTION campus.takes_lead(target text, who text, branch uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS
$$ SELECT branch IS NULL OR campus.works_at(target,who) IS NULL OR branch=ANY(campus.works_at(target,who)) $$;
REVOKE ALL ON FUNCTION campus.takes_lead(text,text,uuid) FROM PUBLIC;

-- A fee plan is for one branch, or for every branch when it names none.
ALTER TABLE campus.fee_plans ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
DROP INDEX campus.fee_plan_names;
CREATE UNIQUE INDEX fee_plan_names ON campus.fee_plans(school_id,year,grade,branch_id,lower(name)) NULLS NOT DISTINCT;
GRANT INSERT(branch_id) ON campus.fee_plans TO campus_api;
CREATE POLICY own_branches ON campus.fee_plans AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR branch_id IS NULL OR branch_id=ANY((SELECT campus.my_branches())::uuid[]));
