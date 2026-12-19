-- Staff records, staff attendance and leave, salaries and monthly payroll. Amounts are integer paise.
CREATE FUNCTION campus.has_role(wanted text[]) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
  AND user_id=campus.user_ctx() AND active AND coalesce(profiles,ARRAY[access_role]) && wanted)
$$;
CREATE FUNCTION campus.hr_manager() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','HR Manager']) $$;
CREATE FUNCTION campus.hr_staff() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','HR Manager','HR User']) $$;
CREATE FUNCTION campus.leave_approver() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','HR Manager','Leave Approver']) $$;

CREATE TABLE campus.employees (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9/-]{0,19}$'),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  designation text NOT NULL CHECK(length(designation) BETWEEN 2 AND 60),
  department text NOT NULL CHECK(length(department) BETWEEN 2 AND 60),
  joined date NOT NULL, left_on date,
  -- The sign-in that can see this person's own leave and payslips.
  login text,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,code), UNIQUE(school_id,login),
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships,
  CHECK(left_on>=joined)
);
CREATE TABLE campus.leave_types (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 60),
  paid boolean NOT NULL,
  -- Working days allowed from April to March. Null means no limit.
  days smallint CHECK(days BETWEEN 0 AND 366),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id)
);
CREATE UNIQUE INDEX leave_type_names ON campus.leave_types(school_id,lower(name));
CREATE TABLE campus.staff_leave (
  school_id text NOT NULL, id uuid NOT NULL, employee_id uuid NOT NULL, type_id uuid NOT NULL,
  from_day date NOT NULL, to_day date NOT NULL, half boolean NOT NULL DEFAULT false,
  reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 200),
  status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),
  requested_by text NOT NULL, decided_by text,
  version integer NOT NULL DEFAULT 1,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees,
  FOREIGN KEY(school_id,type_id) REFERENCES campus.leave_types,
  FOREIGN KEY(school_id,requested_by) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,decided_by) REFERENCES campus.memberships,
  CHECK(to_day>=from_day), CHECK(NOT half OR from_day=to_day),
  CHECK((status='Pending')=(decided_by IS NULL))
);
CREATE INDEX staff_leave_by_employee ON campus.staff_leave(school_id,employee_id);

CREATE TABLE campus.staff_registers (
  school_id text NOT NULL REFERENCES campus.schools, day date NOT NULL,
  version integer NOT NULL CHECK(version>0), actor text NOT NULL,
  PRIMARY KEY(school_id,day),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE TABLE campus.staff_marks (
  school_id text NOT NULL, employee_id uuid NOT NULL, day date NOT NULL,
  status text NOT NULL CHECK(status IN ('Present','Absent','Half day','Leave')),
  PRIMARY KEY(school_id,employee_id,day),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees,
  FOREIGN KEY(school_id,day) REFERENCES campus.staff_registers
);
CREATE TABLE campus.staff_mark_revisions (
  school_id text NOT NULL, day date NOT NULL, version integer NOT NULL,
  actor text NOT NULL, marks jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,day,version),
  FOREIGN KEY(school_id,day) REFERENCES campus.staff_registers,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

-- A monthly salary applies from its first month until a later one replaces it.
CREATE TABLE campus.salaries (
  school_id text NOT NULL, employee_id uuid NOT NULL,
  starts date NOT NULL CHECK(extract(day FROM starts)=1),
  lines jsonb NOT NULL CHECK(jsonb_typeof(lines)='array'),
  actor text NOT NULL, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,employee_id,starts),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
-- HR fixes a run. Accounts then posts and pays its totals, without seeing anyone's salary.
CREATE TABLE campus.pay_runs (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  month date NOT NULL CHECK(extract(day FROM month)=1),
  status text NOT NULL DEFAULT 'Final' CHECK(status IN ('Final','Cancelled')),
  employees integer NOT NULL CHECK(employees>0),
  gross bigint NOT NULL CHECK(gross>0), deductions bigint NOT NULL CHECK(deductions>=0),
  net bigint NOT NULL GENERATED ALWAYS AS (gross-deductions) STORED CHECK(net>=0),
  entry_id uuid, payment_entry uuid,
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,payment_entry) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(status='Final' OR entry_id IS NULL), CHECK(payment_entry IS NULL OR entry_id IS NOT NULL)
);
CREATE UNIQUE INDEX one_live_run ON campus.pay_runs(school_id,month) WHERE status='Final';
-- A payslip is a copy. Later changes to staff, attendance or salaries cannot alter it.
CREATE TABLE campus.payslips (
  school_id text NOT NULL, run_id uuid NOT NULL, employee_id uuid NOT NULL, slip jsonb NOT NULL,
  PRIMARY KEY(school_id,run_id,employee_id),
  FOREIGN KEY(school_id,run_id) REFERENCES campus.pay_runs,
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees
);

CREATE FUNCTION campus.own_employee(employee uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.employees e WHERE e.school_id=campus.school_ctx() AND e.id=employee AND e.login=campus.user_ctx())
$$;
-- Staff cannot read a run's totals, so this only says whether their payslip is current.
CREATE FUNCTION campus.live_run(run uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.pay_runs r WHERE r.school_id=campus.school_ctx() AND r.id=run AND r.status='Final')
$$;
CREATE FUNCTION campus.staff_logins() RETURNS TABLE(login text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name FROM campus.memberships m WHERE m.school_id=campus.school_ctx() AND m.active AND EXISTS(
  SELECT FROM campus.memberships a WHERE a.school_id=campus.school_ctx() AND a.user_id=campus.user_ctx()
   AND a.active AND coalesce(a.profiles,ARRAY[a.access_role]) && ARRAY['Admin','HR Manager'])
$$;
-- School days in a range, leaving out weekly days off and holidays.
CREATE FUNCTION campus.work_days(first date, last date) RETURNS TABLE(day date)
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT g::date FROM generate_series(first::timestamp,last::timestamp,interval '1 day') g
  JOIN campus.school_weeks w ON w.school_id=campus.school_ctx() AND extract(isodow FROM g)::smallint=ANY(w.days)
  WHERE NOT EXISTS(SELECT FROM campus.holidays h WHERE h.school_id=campus.school_ctx() AND h.day=g::date)
$$;
REVOKE ALL ON FUNCTION campus.has_role(text[]),campus.hr_manager(),campus.hr_staff(),campus.leave_approver(),
 campus.own_employee(uuid),campus.live_run(uuid),campus.staff_logins(),campus.work_days(date,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.has_role(text[]),campus.hr_manager(),campus.hr_staff(),campus.leave_approver(),
 campus.own_employee(uuid),campus.live_run(uuid),campus.staff_logins(),campus.work_days(date,date) TO campus_api;

-- A usual starting set of leave. HR can change the allowances.
CREATE FUNCTION campus.default_leave_types() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.leave_types(school_id,name,paid,days)
  VALUES(NEW.id,'Casual leave',true,12),(NEW.id,'Sick leave',true,10),(NEW.id,'Unpaid leave',false,NULL);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.default_leave_types() FROM PUBLIC;
CREATE TRIGGER default_leave_types AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.default_leave_types();
INSERT INTO campus.leave_types(school_id,name,paid,days) SELECT c.id,n,p,d FROM campus.schools c CROSS JOIN (VALUES
  ('Casual leave',true,12),('Sick leave',true,10),('Unpaid leave',false,NULL::int)) x(n,p,d);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['employees','leave_types','staff_leave','staff_registers','staff_marks','staff_mark_revisions',
   'salaries','pay_runs','payslips'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['employees','leave_types','salaries','pay_runs','payslips'] LOOP
  EXECUTE format('CREATE POLICY manager_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['employees','leave_types','salaries'] LOOP
  EXECUTE format('CREATE POLICY manager_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['salaries','pay_runs','payslips'] LOOP
  EXECUTE format('CREATE POLICY manager_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['staff_registers','staff_marks','staff_mark_revisions'] LOOP
  EXECUTE format('CREATE POLICY staff_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.hr_staff()))',t);
  EXECUTE format('CREATE POLICY staff_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.hr_staff()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['staff_registers','staff_marks'] LOOP
  EXECUTE format('CREATE POLICY staff_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.hr_staff()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.hr_staff()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['staff_registers','staff_mark_revisions','salaries','pay_runs'] LOOP
  EXECUTE format('CREATE POLICY own_work ON campus.%I AS RESTRICTIVE FOR INSERT TO campus_api
    WITH CHECK (actor=campus.user_ctx())',t);
 END LOOP;
 -- Leave and payroll count the same working days as the timetable.
 FOREACH t IN ARRAY ARRAY['school_weeks','holidays'] LOOP
  EXECUTE format('CREATE POLICY staff_days ON campus.%I FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
    AND (SELECT campus.has_role(ARRAY[''HR Manager'',''HR User'',''Leave Approver'',''Employee''])))',t);
 END LOOP;
END $$;
CREATE POLICY employee_read ON campus.employees FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND ((SELECT campus.hr_staff() OR campus.leave_approver()) OR login=campus.user_ctx()));
CREATE POLICY type_read ON campus.leave_types FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND (SELECT campus.has_role(ARRAY['Admin','HR Manager','HR User','Leave Approver','Employee'])));
CREATE POLICY own_marks ON campus.staff_marks FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.own_employee(employee_id));
CREATE POLICY leave_read ON campus.staff_leave FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND ((SELECT campus.hr_staff() OR campus.leave_approver()) OR campus.own_employee(employee_id)));
CREATE POLICY leave_insert ON campus.staff_leave FOR INSERT TO campus_api WITH CHECK (school_id=campus.school_ctx()
 AND requested_by=campus.user_ctx() AND ((SELECT campus.hr_staff()) OR campus.own_employee(employee_id)));
-- Nobody decides their own leave, apart from a school administrator.
CREATE POLICY leave_decide ON campus.staff_leave FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND status IN ('Pending','Approved') AND (SELECT campus.leave_approver())
  AND (NOT campus.own_employee(employee_id) OR (SELECT campus.has_role(ARRAY['Admin']))))
 WITH CHECK (school_id=campus.school_ctx() AND decided_by=campus.user_ctx() AND (SELECT campus.leave_approver())
  AND (NOT campus.own_employee(employee_id) OR (SELECT campus.has_role(ARRAY['Admin']))));
CREATE POLICY leave_withdraw ON campus.staff_leave FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND status='Pending' AND campus.own_employee(employee_id))
 WITH CHECK (school_id=campus.school_ctx() AND status='Cancelled' AND decided_by=campus.user_ctx()
  AND campus.own_employee(employee_id));
CREATE POLICY finance_read ON campus.pay_runs FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND status='Final' AND (SELECT campus.finance_reader()));
CREATE POLICY manager_cancel ON campus.pay_runs FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND status='Final' AND entry_id IS NULL AND (SELECT campus.hr_manager()))
 WITH CHECK (school_id=campus.school_ctx() AND entry_id IS NULL AND (SELECT campus.hr_manager()));
CREATE POLICY finance_post ON campus.pay_runs FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND status='Final' AND (SELECT campus.finance_writer()))
 WITH CHECK (school_id=campus.school_ctx() AND status='Final' AND (SELECT campus.finance_writer()));
CREATE POLICY own_slip ON campus.payslips FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.own_employee(employee_id) AND campus.live_run(run_id));

GRANT SELECT ON campus.employees,campus.leave_types,campus.staff_leave,campus.staff_registers,campus.staff_marks,
 campus.staff_mark_revisions,campus.salaries,campus.pay_runs,campus.payslips TO campus_api;
GRANT INSERT(school_id,id,code,name,designation,department,joined,left_on,login),
 UPDATE(code,name,designation,department,joined,left_on,login,version) ON campus.employees TO campus_api;
GRANT INSERT(school_id,id,name,paid,days,active),UPDATE(name,days,active,version) ON campus.leave_types TO campus_api;
GRANT INSERT(school_id,id,employee_id,type_id,from_day,to_day,half,reason,requested_by),
 UPDATE(status,decided_by,version) ON campus.staff_leave TO campus_api;
GRANT INSERT,UPDATE(version,actor) ON campus.staff_registers TO campus_api;
GRANT INSERT,UPDATE(status) ON campus.staff_marks TO campus_api;
GRANT INSERT(school_id,day,version,actor,marks) ON campus.staff_mark_revisions TO campus_api;
GRANT INSERT(school_id,employee_id,starts,lines,actor),UPDATE(lines,actor,version) ON campus.salaries TO campus_api;
GRANT INSERT(school_id,id,month,employees,gross,deductions,actor),UPDATE(status,entry_id,payment_entry) ON campus.pay_runs TO campus_api;
GRANT INSERT ON campus.payslips TO campus_api;

-- Payroll posts to Salaries, Statutory dues and the new Salaries payable account.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.journal_entries'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%Fee bill%';
 EXECUTE format('ALTER TABLE campus.journal_entries DROP CONSTRAINT %I',c);
 IF EXISTS(SELECT FROM campus.accounts WHERE code='2200' OR lower(name)='salaries payable') THEN
  RAISE EXCEPTION 'An account already uses code 2200 or the name Salaries payable. Rename it before upgrading.';
 END IF;
END $$;
ALTER TABLE campus.journal_entries ADD CONSTRAINT journal_series CHECK((series,kind) IN (('JV','Journal'),('FB','Fee bill'),
 ('RC','Fee payment'),('CN','Concession'),('RV','Reversal'),('CL','Year close'),('PR','Payroll'),('PY','Salary payment')));
CREATE FUNCTION campus.payroll_accounts(target text) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO campus.accounts(school_id,code,name,type,system) VALUES(target,'2200','Salaries payable','Liability',true);
 UPDATE campus.accounts SET system=true,active=true WHERE school_id=target AND code IN ('2100','5000');
$$;
REVOKE ALL ON FUNCTION campus.payroll_accounts(text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION campus.create_chart() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.create_school_accounts(NEW.id);
 PERFORM campus.payroll_accounts(NEW.id);
 RETURN NEW;
END $$;
SELECT campus.payroll_accounts(id) FROM campus.schools;
