-- Bills this year's fees after a class has moved up early, and records what families and suppliers
-- already owed when the school started here.

-- Enrolments that closed because the student moved up or repeats, while the student is still here.
-- The next enrolment can be in a branch that the accountant does not see, so this reads past row security.
CREATE FUNCTION campus.moved_up() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n.previous_id FROM campus.annual_enrolments n
 WHERE n.school_id=campus.school_ctx() AND n.kind IN ('Promotion','Repeat') AND (SELECT campus.finance_reader())
  AND EXISTS(SELECT FROM campus.annual_enrolments a WHERE (a.school_id,a.student_id)=(n.school_id,n.student_id) AND a.active)
$$;
REVOKE ALL ON FUNCTION campus.moved_up() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.moved_up() TO campus_api;

-- Dues from before are an ordinary fee bill, credited to the General fund instead of income.
-- They can have been due long before the day they are entered for.
DO $$
DECLARE c text; t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['fee_schedules','fee_bills'] LOOP
  EXECUTE format('ALTER TABLE campus.%I DROP CONSTRAINT %I',t,t||'_service');
  EXECUTE format('ALTER TABLE campus.%I ADD CONSTRAINT %I CHECK(service IN (''Transport'',''Hostel'',''Shop'',''Previous''))',t,t||'_service');
 END LOOP;
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.fee_bills'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%due >= issued%';
 EXECUTE format('ALTER TABLE campus.fee_bills DROP CONSTRAINT %I',c);
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.supplier_bills'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%due >= posted%';
 EXECUTE format('ALTER TABLE campus.supplier_bills DROP CONSTRAINT %I',c);
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.supplier_bill_lines'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%Expense%';
 EXECUTE format('ALTER TABLE campus.supplier_bill_lines DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.fee_bills
 ADD CONSTRAINT fee_bills_due CHECK(due>=issued OR service IS NOT DISTINCT FROM 'Previous');
CREATE UNIQUE INDEX one_previous_due ON campus.fee_bills(school_id,student_id,lower(label))
 WHERE cancel_entry IS NULL AND service='Previous';

ALTER TABLE campus.supplier_bills ADD COLUMN previous boolean NOT NULL DEFAULT false,
 ADD CONSTRAINT supplier_bills_due CHECK(due>=posted OR previous),
 ADD CONSTRAINT previous_without_order CHECK(NOT previous OR order_id IS NULL);
GRANT INSERT(previous) ON campus.supplier_bills TO campus_api;
ALTER TABLE campus.supplier_bill_lines
 ADD CONSTRAINT supplier_bill_lines_kind CHECK(kind IN ('Stock','Asset','Expense','Previous'));
