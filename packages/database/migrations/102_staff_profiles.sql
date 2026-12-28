-- More about each staff member, HR limited to a person's own branches, sign-ins that end with the last day,
-- and what the staff reports count outside HR.

-- What HR staff need for their daily work. Null means nobody has filled it in yet.
ALTER TABLE campus.employees
 ADD COLUMN branch_id uuid,
 ADD COLUMN category text CHECK(category IN ('Teaching','Non-teaching')),
 ADD COLUMN employment text CHECK(employment IN ('Permanent','Contract','Part-time','Visiting','Trainee')),
 ADD COLUMN probation_ends date,
 ADD COLUMN confirmed_on date,
 ADD COLUMN manager_id uuid,
 ADD COLUMN work_phone text NOT NULL DEFAULT '' CHECK(length(work_phone)<=20),
 ADD COLUMN work_email text NOT NULL DEFAULT '' CHECK(length(work_email)<=254),
 -- The sign-in was turned off because the last day passed. It happens once, so an administrator can turn it on again.
 ADD COLUMN access_ended boolean NOT NULL DEFAULT false,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches,
 ADD FOREIGN KEY(school_id,manager_id) REFERENCES campus.employees,
 ADD CHECK(manager_id<>id), ADD CHECK(probation_ends>=joined), ADD CHECK(confirmed_on>=joined);
CREATE INDEX employee_managers ON campus.employees(school_id,manager_id);
GRANT INSERT(branch_id,category,employment,probation_ends,confirmed_on,manager_id,work_phone,work_email),
 UPDATE(branch_id,category,employment,probation_ends,confirmed_on,manager_id,work_phone,work_email,access_ended)
 ON campus.employees TO campus_api;

-- Everyone in a school with one branch works there. In a school with several, the branch of the sign-in tells.
-- Without a branch a person works for the whole school.
ALTER TABLE campus.employees DISABLE TRIGGER audit_change;
UPDATE campus.employees e SET branch_id=b.id FROM campus.branches b WHERE b.school_id=e.school_id AND (
 (SELECT count(*) FROM campus.branches x WHERE x.school_id=e.school_id)=1
 OR (SELECT array_agg(s.branch_id) FROM campus.staff_branches s WHERE s.school_id=e.school_id AND s.login=e.login)=ARRAY[b.id]);
ALTER TABLE campus.employees ENABLE TRIGGER audit_change;

-- Private details. HR managers read and change them, and each person reads their own.
CREATE TABLE campus.employee_details (
  school_id text NOT NULL, employee_id uuid NOT NULL,
  born date, gender text NOT NULL DEFAULT '' CHECK(length(gender)<=20),
  blood_group text NOT NULL DEFAULT '' CHECK(length(blood_group)<=3),
  marital_status text NOT NULL DEFAULT '' CHECK(length(marital_status)<=20),
  phone text NOT NULL DEFAULT '' CHECK(length(phone)<=20),
  email text NOT NULL DEFAULT '' CHECK(length(email)<=254),
  current_address text NOT NULL DEFAULT '' CHECK(length(current_address)<=300),
  permanent_address text NOT NULL DEFAULT '' CHECK(length(permanent_address)<=300),
  -- Whom to call in an emergency: name, relationship and phone.
  contacts jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(contacts)='array' AND jsonb_array_length(contacts)<=2),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,employee_id),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees
);
ALTER TABLE campus.employee_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.employee_details FORCE ROW LEVEL SECURITY;
CREATE POLICY manager_access ON campus.employee_details TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()));
CREATE POLICY own_read ON campus.employee_details FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.own_employee(employee_id));
GRANT SELECT,INSERT ON campus.employee_details TO campus_api;
GRANT UPDATE(born,gender,blood_group,marital_status,phone,email,current_address,permanent_address,contacts,version)
 ON campus.employee_details TO campus_api;

-- The audit log says which private details changed, never what they were or are.
CREATE FUNCTION campus.audit_private_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d jsonb;
BEGIN
 SELECT coalesce(jsonb_object_agg(n.key,CASE TG_OP WHEN 'INSERT' THEN 'Added' ELSE 'Changed' END),'{}') INTO d
  FROM jsonb_each(to_jsonb(NEW)) n
  WHERE n.key NOT IN ('school_id','employee_id','version') AND CASE TG_OP
   WHEN 'INSERT' THEN n.value NOT IN ('null','""','[]')
   ELSE n.value IS DISTINCT FROM to_jsonb(OLD)->n.key END;
 IF d<>'{}' THEN
  INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record,detail)
  VALUES(NEW.school_id,campus.user_ctx(),'Record',CASE TG_OP WHEN 'INSERT' THEN 'Created' ELSE 'Changed' END,
   TG_TABLE_NAME,NEW.employee_id::text,d);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.audit_private_change() FROM PUBLIC;
CREATE TRIGGER audit_private_change AFTER INSERT OR UPDATE ON campus.employee_details
 FOR EACH ROW EXECUTE FUNCTION campus.audit_private_change();

-- HR staff who are limited to some branches see the people of those branches, and always themselves. People who
-- work for the whole school, such as a principal, stay with HR staff who have no limit.
CREATE FUNCTION campus.my_staff() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT e.id FROM campus.employees e WHERE e.school_id=campus.school_ctx()
  AND (e.branch_id=ANY(campus.my_branches()) OR e.login=campus.user_ctx())
$$;
CREATE POLICY own_branches ON campus.employees AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR branch_id=ANY((SELECT campus.my_branches())::uuid[]) OR login=campus.user_ctx());
DO $$
DECLARE t text; r record; body text;
BEGIN
 FOREACH t IN ARRAY ARRAY['employee_details','staff_leave','staff_marks','salaries','payslips'] LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR employee_id IN (SELECT campus.my_staff()))',t);
 END LOOP;
 -- Photos are read past row security, so these ask about the branch themselves.
 FOR r IN SELECT * FROM (VALUES
  ('photo_links','AND (me.hr OR e.login=me.login)',
   'AND ((me.hr AND ((SELECT campus.my_branches()) IS NULL OR e.id IN (SELECT campus.my_staff()))) OR e.login=me.login)'),
  ('photo_target','EXISTS(SELECT FROM campus.employees WHERE school_id=school AND id=ref::uuid)',
   'EXISTS(SELECT FROM campus.employees WHERE school_id=school AND id=ref::uuid AND (campus.my_branches() IS NULL OR id IN (SELECT campus.my_staff())))')
 ) x(name,old,new) LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p WHERE p.pronamespace='campus'::regnamespace AND p.proname=r.name;
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN RAISE EXCEPTION 'Cannot update %',r.name; END IF;
  EXECUTE replace(body,r.old,r.new);
 END LOOP;
END $$;

-- What another branch already uses, for somebody who cannot see that record.
CREATE FUNCTION campus.staff_taken(own uuid, number text, account text) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN bool_or(e.id=own) THEN 'id' WHEN bool_or(e.code=number) THEN 'code' WHEN bool_or(e.login=account) THEN 'login' END
 FROM campus.employees e WHERE e.school_id=campus.school_ctx() AND campus.hr_manager()
  AND ((e.id<>own AND (e.code=number OR e.login=account))
   OR (e.id=own AND campus.my_branches() IS NOT NULL AND e.id NOT IN (SELECT campus.my_staff())))
$$;
-- The name of a reporting manager, who can work at another branch.
CREATE FUNCTION campus.manager_name(employee uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.name FROM campus.employees e JOIN campus.employees m ON (m.school_id,m.id)=(e.school_id,e.manager_id)
 WHERE e.school_id=campus.school_ctx() AND e.id=employee AND (campus.own_employee(e.id)
  OR (campus.hr_staff() AND (campus.my_branches() IS NULL OR e.id IN (SELECT campus.my_staff()))))
$$;

-- Turns off the sign-in of everyone whose last day has passed. Someone who is also a parent or a student here
-- keeps that part. The school's first administrator is protected, as in Team access.
CREATE FUNCTION campus.close_leavers() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE today date := (now() AT TIME ZONE 'Asia/Kolkata')::date; done integer;
BEGIN
 WITH gone AS (
  UPDATE campus.employees e SET access_ended=true
  WHERE e.school_id=campus.school_ctx() AND e.left_on<today AND e.login IS NOT NULL AND NOT e.access_ended
   AND e.login<>'staff-'||e.school_id RETURNING e.school_id,e.login
 )
 UPDATE campus.memberships m SET revision=m.revision+1,
  active=m.active AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Parent','Student'],
  access_role=CASE WHEN m.profiles && ARRAY['Parent','Student'] THEN 'Viewer' ELSE m.access_role END,
  profiles=CASE WHEN m.profiles && ARRAY['Parent','Student']
   THEN ARRAY(SELECT p FROM unnest(m.profiles) p WHERE p IN ('Parent','Student')) ELSE m.profiles END
 FROM gone g WHERE (m.school_id,m.user_id)=(g.school_id,g.login);
 GET DIAGNOSTICS done=ROW_COUNT;
 RETURN done;
END $$;

-- The reports count students and timetable periods. HR staff get the numbers, not the records.
CREATE FUNCTION campus.students_by_branch() RETURNS TABLE(branch_id uuid, students integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.branch_id,count(*)::int FROM campus.annual_enrolments a
 WHERE a.school_id=campus.school_ctx() AND a.active AND campus.hr_staff()
  AND (campus.my_branches() IS NULL OR a.branch_id=ANY(campus.my_branches())) GROUP BY 1
$$;
CREATE FUNCTION campus.teaching_load(of_year integer) RETURNS TABLE(login text, periods integer, sections integer, subjects integer, leads integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH lessons AS (
  SELECT l.teacher,count(*)::int AS periods,count(DISTINCT l.section_id)::int AS sections,count(DISTINCT l.subject_id)::int AS subjects
  FROM campus.timetable_lessons l WHERE l.school_id=campus.school_ctx() AND l.year=of_year AND l.teacher IS NOT NULL GROUP BY 1
 ), classes AS (
  SELECT t.teacher,count(*)::int AS leads FROM campus.section_teachers t
  JOIN campus.sections s ON (s.school_id,s.id)=(t.school_id,t.section_id)
  WHERE t.school_id=campus.school_ctx() AND s.year=of_year AND t.teacher IS NOT NULL GROUP BY 1
 )
 SELECT coalesce(l.teacher,c.teacher),coalesce(l.periods,0),coalesce(l.sections,0),coalesce(l.subjects,0),coalesce(c.leads,0)
 FROM lessons l FULL JOIN classes c ON c.teacher=l.teacher
 WHERE campus.hr_staff() AND (campus.my_branches() IS NULL
  OR coalesce(l.teacher,c.teacher) IN (SELECT e.login FROM campus.employees e WHERE e.school_id=campus.school_ctx() AND e.id IN (SELECT campus.my_staff())))
$$;
REVOKE ALL ON FUNCTION campus.my_staff(),campus.staff_taken(uuid,text,text),campus.manager_name(uuid),campus.close_leavers(),
 campus.students_by_branch(),campus.teaching_load(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.my_staff(),campus.staff_taken(uuid,text,text),campus.manager_name(uuid),campus.close_leavers(),
 campus.students_by_branch(),campus.teaching_load(integer) TO campus_api;
GRANT EXECUTE ON FUNCTION campus.close_leavers() TO campus_worker;

-- Someone who came late was at work all day.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.staff_marks'::regclass AND contype='c';
 EXECUTE format('ALTER TABLE campus.staff_marks DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.staff_marks ADD CONSTRAINT staff_mark_status CHECK(status IN ('Present','Late','Absent','Half day','Leave'));

CREATE OR REPLACE FUNCTION campus.log_download(kind text, total integer, filters text, address inet) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE allowed text[];
BEGIN
 allowed := CASE
  WHEN kind IN ('Audit log','Staff report') THEN ARRAY['Admin']
  WHEN kind IN ('Leads','Lead report','Rows to fix') THEN ARRAY['Admin','CRM Admin'] END;
 IF campus.school_ctx() IS NULL OR allowed IS NULL OR NOT campus.has_role(allowed) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,detail,ip)
 VALUES(campus.school_ctx(),campus.user_ctx(),'Download','Downloaded',kind,
  jsonb_build_object('rows',total,'filters',left(filters,200)),address);
END $$;
