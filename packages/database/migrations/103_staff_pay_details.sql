-- Where a salary is paid, and the PAN, UAN and ESI number of a staff member. The API encrypts them before they
-- get here, with a key that is not in the database.
CREATE TABLE campus.employee_pay_details (
  school_id text NOT NULL, employee_id uuid NOT NULL,
  -- The account holder, account number, IFSC, PAN, UAN and ESI number together.
  sealed bytea NOT NULL,
  -- Keyed fingerprints. They show that a number is filled in, changed or used twice, and not what it is.
  bank_mark text CHECK(length(bank_mark)=64), pan_mark text CHECK(length(pan_mark)=64),
  uan_mark text CHECK(length(uan_mark)=64), esi_mark text CHECK(length(esi_mark)=64),
  version integer NOT NULL DEFAULT 1, updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,employee_id),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees,
  UNIQUE(school_id,pan_mark), UNIQUE(school_id,uan_mark), UNIQUE(school_id,esi_mark)
);
CREATE INDEX employee_bank_marks ON campus.employee_pay_details(school_id,bank_mark);
ALTER TABLE campus.employee_pay_details ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.employee_pay_details FORCE ROW LEVEL SECURITY;
CREATE POLICY manager_access ON campus.employee_pay_details TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()));
CREATE POLICY own_read ON campus.employee_pay_details FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.own_employee(employee_id));
CREATE POLICY own_branches ON campus.employee_pay_details AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR employee_id IN (SELECT campus.my_staff()));
GRANT SELECT,INSERT ON campus.employee_pay_details TO campus_api;
GRANT UPDATE(sealed,bank_mark,pan_mark,uan_mark,esi_mark,version,updated) ON campus.employee_pay_details TO campus_api;

-- The audit log says which numbers changed, never what they were or are.
CREATE FUNCTION campus.audit_pay_details() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE d jsonb;
BEGIN
 SELECT coalesce(jsonb_object_agg(x.name,CASE WHEN x.old IS NULL THEN 'Added' WHEN x.new IS NULL THEN 'Removed' ELSE 'Changed' END),'{}') INTO d
 FROM (VALUES
  ('bank account',CASE TG_OP WHEN 'UPDATE' THEN OLD.bank_mark END,NEW.bank_mark),
  ('PAN',CASE TG_OP WHEN 'UPDATE' THEN OLD.pan_mark END,NEW.pan_mark),
  ('UAN',CASE TG_OP WHEN 'UPDATE' THEN OLD.uan_mark END,NEW.uan_mark),
  ('ESI number',CASE TG_OP WHEN 'UPDATE' THEN OLD.esi_mark END,NEW.esi_mark)
 ) x(name,old,new) WHERE x.old IS DISTINCT FROM x.new;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record,detail)
 VALUES(NEW.school_id,campus.user_ctx(),'Record',CASE TG_OP WHEN 'INSERT' THEN 'Created' ELSE 'Changed' END,
  'employee_pay_details',NEW.employee_id::text,CASE WHEN d='{}' THEN '{"account holder":"Changed"}' ELSE d END);
 RETURN NULL;
END $$;
CREATE TRIGGER audit_pay_details AFTER INSERT OR UPDATE ON campus.employee_pay_details
 FOR EACH ROW EXECUTE FUNCTION campus.audit_pay_details();

-- Showing the full numbers of somebody is written down too, in the transaction that reads them.
CREATE FUNCTION campus.log_pay_details_seen(employee uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.hr_manager() OR NOT EXISTS(SELECT FROM campus.employees e WHERE e.school_id=campus.school_ctx() AND e.id=employee
   AND (campus.my_branches() IS NULL OR e.id IN (SELECT campus.my_staff()))) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record)
 VALUES(campus.school_ctx(),campus.user_ctx(),'Record','Viewed','employee_pay_details',employee::text);
END $$;

-- Which of these numbers another staff member already has, also when they work at another branch.
CREATE FUNCTION campus.pay_details_taken(own uuid, bank text, pan text, uan text, esi text) RETURNS text[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT array_remove(ARRAY[
   CASE WHEN bool_or(p.bank_mark=bank) THEN 'bank' END, CASE WHEN bool_or(p.pan_mark=pan) THEN 'PAN' END,
   CASE WHEN bool_or(p.uan_mark=uan) THEN 'UAN' END, CASE WHEN bool_or(p.esi_mark=esi) THEN 'ESI number' END],NULL)
 FROM campus.employee_pay_details p WHERE p.school_id=campus.school_ctx() AND campus.hr_manager() AND p.employee_id<>own
$$;
REVOKE ALL ON FUNCTION campus.audit_pay_details(),campus.log_pay_details_seen(uuid),
 campus.pay_details_taken(uuid,text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.log_pay_details_seen(uuid),campus.pay_details_taken(uuid,text,text,text,text) TO campus_api;
