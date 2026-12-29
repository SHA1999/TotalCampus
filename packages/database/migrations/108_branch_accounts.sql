-- One set of accounts, with a branch on every line. A line without a branch is shared by the whole school.
-- Fees follow the student and salaries follow the staff member. For everything else somebody chooses.

-- The branch of a school that has never had a second one. Nobody has to choose it there.
CREATE FUNCTION campus.single_branch() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT min(id::text)::uuid FROM campus.branches WHERE school_id=campus.school_ctx() HAVING count(*)=1
$$;
REVOKE ALL ON FUNCTION campus.single_branch() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.single_branch() TO campus_api;

ALTER TABLE campus.journal_lines ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
-- The branch where the student was when the bill was made. It stays when the student moves.
ALTER TABLE campus.fee_bills ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
ALTER TABLE campus.purchase_orders ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
ALTER TABLE campus.supplier_bills ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
ALTER TABLE campus.assets ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;

-- What is already in the books. A school with one branch puts everything there.
-- Elsewhere fees and the goods sold with them get their branch, and other costs stay shared.
ALTER TABLE campus.fee_bills DISABLE TRIGGER USER;
ALTER TABLE campus.supplier_bills DISABLE TRIGGER USER;
ALTER TABLE campus.purchase_orders DISABLE TRIGGER USER;
ALTER TABLE campus.assets DISABLE TRIGGER USER;
UPDATE campus.fee_bills b SET branch_id=a.branch_id FROM campus.annual_enrolments a
 WHERE (a.school_id,a.id)=(b.school_id,b.enrolment_id);
CREATE TEMP TABLE only_branches ON COMMIT DROP AS
 SELECT school_id,min(id::text)::uuid AS id FROM campus.branches GROUP BY school_id HAVING count(*)=1;
UPDATE campus.supplier_bills x SET branch_id=o.id FROM only_branches o WHERE o.school_id=x.school_id;
UPDATE campus.purchase_orders x SET branch_id=o.id FROM only_branches o WHERE o.school_id=x.school_id;
UPDATE campus.assets x SET branch_id=o.id FROM only_branches o WHERE o.school_id=x.school_id;
UPDATE campus.journal_lines x SET branch_id=o.id FROM only_branches o WHERE o.school_id=x.school_id;
ALTER TABLE campus.fee_bills ENABLE TRIGGER USER;
ALTER TABLE campus.supplier_bills ENABLE TRIGGER USER;
ALTER TABLE campus.purchase_orders ENABLE TRIGGER USER;
ALTER TABLE campus.assets ENABLE TRIGGER USER;

CREATE TEMP TABLE entry_branches ON COMMIT DROP AS
 SELECT x.school_id,x.entry_id,min(x.branch_id::text)::uuid AS id FROM (
  SELECT school_id,entry_id,branch_id FROM campus.fee_bills
  UNION SELECT p.school_id,p.entry_id,b.branch_id FROM campus.fee_payments p
   JOIN campus.fee_bills b ON (b.school_id,b.id)=(p.school_id,p.bill_id)
  UNION SELECT m.school_id,m.entry_id,b.branch_id FROM campus.stock_movements m
   JOIN campus.fee_bill_goods g ON (g.school_id,g.id)=(m.school_id,m.goods_id)
   JOIN campus.fee_bills b ON (b.school_id,b.id)=(g.school_id,g.bill_id)
  -- Payroll of people who all work at one branch.
  UNION SELECT r.school_id,r.entry_id,(s.slip->>'branchId')::uuid FROM campus.pay_runs r
   JOIN campus.payslips s ON (s.school_id,s.run_id)=(r.school_id,r.id) WHERE r.entry_id IS NOT NULL
 ) x WHERE x.school_id NOT IN (SELECT school_id FROM only_branches)
 GROUP BY 1,2 HAVING count(DISTINCT x.branch_id)=1 AND bool_and(x.branch_id IS NOT NULL);
UPDATE campus.journal_lines l SET branch_id=e.id FROM entry_branches e
 WHERE (e.school_id,e.entry_id)=(l.school_id,l.entry_id) AND l.branch_id IS NULL;
-- A correction has the lines of the entry it corrects, in the same order.
UPDATE campus.journal_lines l SET branch_id=o.branch_id FROM campus.journal_entries e,campus.journal_lines o
 WHERE (e.school_id,e.id)=(l.school_id,l.entry_id) AND e.reverses IS NOT NULL
  AND (o.school_id,o.entry_id,o.line)=(e.school_id,e.reverses,l.line) AND l.branch_id IS DISTINCT FROM o.branch_id;

CREATE FUNCTION campus.fee_bill_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 SELECT a.branch_id INTO NEW.branch_id FROM campus.annual_enrolments a
  WHERE a.school_id=NEW.school_id AND a.id=NEW.enrolment_id;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.fee_bill_branch() FROM PUBLIC;
CREATE TRIGGER fee_bill_branch BEFORE INSERT ON campus.fee_bills
 FOR EACH ROW EXECUTE FUNCTION campus.fee_bill_branch();
CREATE OR REPLACE VIEW campus.fee_balances WITH (security_invoker=true) AS
 SELECT b.school_id,b.id AS bill_id,b.admission_id,b.student_id,b.enrolment_id,b.entry_id,b.label,b.issued,b.due,
  b.cancel_entry IS NOT NULL AS cancelled,b.amount,p.paid,p.conceded,
  CASE WHEN b.cancel_entry IS NULL THEN b.amount-p.paid-p.conceded ELSE 0 END AS outstanding,b.branch_id
 FROM campus.fee_bills b CROSS JOIN LATERAL (
  SELECT coalesce(sum(amount) FILTER(WHERE kind='Payment'),0)::bigint AS paid,
   coalesce(sum(amount) FILTER(WHERE kind='Concession'),0)::bigint AS conceded
  FROM campus.fee_payments x WHERE (x.school_id,x.bill_id)=(b.school_id,b.id) AND x.reversal_entry IS NULL
 ) p;

-- The two postings of an admission confirmed in the CRM, as before, now with the branch.
DROP FUNCTION campus.post_system_entry(text,text,text,date,text,text,text,uuid,bigint);
CREATE FUNCTION campus.post_system_entry(school text,target_series text,target_kind text,day date,text_memo text,
  debit_account text,credit_account text,student uuid,value bigint,branch uuid) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE fy integer:=campus.fiscal_year(day); n integer; entry uuid:=gen_random_uuid();
BEGIN
 PERFORM pg_advisory_xact_lock(9,hashtext(school));
 INSERT INTO campus.fiscal_years(school_id,year) VALUES(school,fy) ON CONFLICT DO NOTHING;
 INSERT INTO campus.voucher_counters AS c(school_id,series,year,last) VALUES(school,target_series,fy,1)
  ON CONFLICT(school_id,series,year) DO UPDATE SET last=c.last+1 RETURNING last INTO n;
 INSERT INTO campus.journal_entries(school_id,id,series,number,year,posted,kind,memo,actor)
  VALUES(school,entry,target_series,n,fy,day,target_kind,text_memo,campus.user_ctx());
 INSERT INTO campus.journal_lines(school_id,entry_id,line,account,student_id,debit,credit,branch_id)
  VALUES(school,entry,1,debit_account,CASE WHEN debit_account='1200' THEN student END,value,0,branch),
        (school,entry,2,credit_account,CASE WHEN credit_account='1200' THEN student END,0,value,branch);
 RETURN entry;
END $$;
REVOKE ALL ON FUNCTION campus.post_system_entry(text,text,text,date,text,text,text,uuid,bigint,uuid) FROM PUBLIC;
DO $$
DECLARE r record; body text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('bill_admission','pupil,value)','pupil,value,(SELECT a.branch_id FROM campus.annual_enrolments a WHERE a.school_id=school AND a.id=enrolment))'),
  ('settle_admission','b.outstanding INTO','b.outstanding,b.branch_id INTO'),
  ('settle_admission','bill.student_id,bill.outstanding)','bill.student_id,bill.outstanding,bill.branch_id)')
 ) x(name,old,new) LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p WHERE p.pronamespace='campus'::regnamespace AND p.proname=r.name;
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN RAISE EXCEPTION 'Cannot update %',r.name; END IF;
  EXECUTE replace(body,r.old,r.new);
 END LOOP;
END $$;

-- Somebody who is limited to branches sees the money of those branches, and nothing shared.
-- The rules are for reading: a student who moved can still pay a bill of the branch they left.
CREATE POLICY own_branches ON campus.journal_lines AS RESTRICTIVE FOR SELECT TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR branch_id=ANY((SELECT campus.my_branches())::uuid[]));
CREATE POLICY own_branches ON campus.fee_payments AS RESTRICTIVE FOR SELECT TO campus_api
 USING((SELECT campus.my_branches()) IS NULL
  OR EXISTS(SELECT FROM campus.fee_bills b WHERE (b.school_id,b.id)=(fee_payments.school_id,fee_payments.bill_id))
  OR EXISTS(SELECT FROM campus.journal_lines l WHERE (l.school_id,l.entry_id)=(fee_payments.school_id,fee_payments.entry_id)));
CREATE POLICY own_branches ON campus.fee_receipts AS RESTRICTIVE FOR SELECT TO campus_api
 USING((SELECT campus.my_branches()) IS NULL
  OR EXISTS(SELECT FROM campus.journal_lines l WHERE (l.school_id,l.entry_id)=(fee_receipts.school_id,fee_receipts.entry_id))
  OR EXISTS(SELECT FROM campus.fee_payments p WHERE (p.school_id,p.receipt_id)=(fee_receipts.school_id,fee_receipts.id)));
CREATE POLICY own_branches ON campus.payment_orders AS RESTRICTIVE FOR SELECT TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR created_by=campus.user_ctx()
  OR EXISTS(SELECT FROM campus.fee_receipts r WHERE (r.school_id,r.id)=(payment_orders.school_id,payment_orders.receipt_id))
  OR EXISTS(SELECT FROM campus.onboardings o WHERE (o.school_id,o.id)=(payment_orders.school_id,payment_orders.onboarding_id))
  OR EXISTS(SELECT FROM jsonb_array_elements(allocations) a JOIN campus.fee_bills b
   ON b.school_id=payment_orders.school_id AND b.id=(a->>'bill')::uuid));
CREATE POLICY own_branches ON campus.payment_refunds AS RESTRICTIVE FOR SELECT TO campus_api
 USING((SELECT campus.my_branches()) IS NULL
  OR EXISTS(SELECT FROM campus.payment_orders o WHERE (o.school_id,o.id)=(payment_refunds.school_id,payment_refunds.order_id)));
DO $$
DECLARE r record; t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['purchase_orders','supplier_bills','assets'] LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR branch_id=ANY((SELECT campus.my_branches())::uuid[]))',t);
 END LOOP;
 FOR r IN SELECT * FROM (VALUES ('purchase_order_lines','order_id','purchase_orders'),
   ('supplier_bill_lines','bill_id','supplier_bills'),('supplier_payments','bill_id','supplier_bills'),
   ('depreciation_lines','asset_id','assets')) x(name,col,parent) LOOP
  EXECUTE format('CREATE POLICY own_branches ON campus.%1$I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR EXISTS(SELECT FROM campus.%3$I x
    WHERE (x.school_id,x.id)=(%1$I.school_id,%1$I.%2$I)))',r.name,r.col,r.parent);
 END LOOP;
END $$;
GRANT INSERT(branch_id) ON campus.purchase_orders,campus.supplier_bills TO campus_api;
GRANT INSERT(branch_id),UPDATE(branch_id) ON campus.assets TO campus_api;

-- Whether the person asking sees every line of an entry, so that it can be reversed as a whole.
CREATE FUNCTION campus.sees_entry(entry uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT campus.my_branches() IS NULL OR NOT EXISTS(SELECT FROM campus.journal_lines l
  WHERE l.school_id=campus.school_ctx() AND l.entry_id=entry AND (l.branch_id=ANY(campus.my_branches())) IS NOT TRUE)
$$;
-- These numbers are one sequence for the school, also for somebody who sees only a part of it.
CREATE FUNCTION campus.last_asset_number() RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(max(number),0) FROM campus.assets WHERE school_id=campus.school_ctx() AND (SELECT campus.finance_reader())
$$;
CREATE FUNCTION campus.supplier_bill_entered(supplier uuid, bill text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (SELECT campus.finance_reader()) AND EXISTS(SELECT FROM campus.supplier_bills
  WHERE school_id=campus.school_ctx() AND supplier_id=supplier AND lower(bill_no)=lower(bill) AND cancel_entry IS NULL)
$$;
-- What a month of salaries costs each branch. Accounts gets totals and never a payslip.
-- Payslips from before migration 102 do not hold a branch, so those use the person's current one.
CREATE FUNCTION campus.pay_run_branches(run uuid)
RETURNS TABLE(branch_id uuid, employees integer, gross bigint, deductions bigint, net bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT x.branch,count(*)::int,sum(x.gross)::bigint,sum(x.deductions)::bigint,sum(x.gross-x.deductions)::bigint FROM (
  SELECT coalesce(campus.single_branch(),CASE WHEN s.slip ? 'branchId' THEN (s.slip->>'branchId')::uuid ELSE e.branch_id END) AS branch,
   (s.slip->>'gross')::bigint AS gross,(s.slip->>'deductions')::bigint AS deductions
  FROM campus.payslips s JOIN campus.employees e ON (e.school_id,e.id)=(s.school_id,s.employee_id)
  WHERE s.school_id=campus.school_ctx() AND s.run_id=run AND campus.finance_reader()
 ) x WHERE campus.my_branches() IS NULL OR x.branch=ANY(campus.my_branches())
 GROUP BY x.branch ORDER BY x.branch NULLS LAST
$$;
REVOKE ALL ON FUNCTION campus.sees_entry(uuid),campus.last_asset_number(),campus.supplier_bill_entered(uuid,text),
 campus.pay_run_branches(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.sees_entry(uuid),campus.last_asset_number(),campus.supplier_bill_entered(uuid,text),
 campus.pay_run_branches(uuid) TO campus_api;
