-- Double-entry ledger and fee billing. Amounts are integer paise.
-- Posted entries are append-only. Corrections use a linked reversal.
CREATE FUNCTION campus.finance_reader() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
  AND user_id=campus.user_ctx() AND active AND coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin','Accounts Manager','Accounts User'])
$$;
CREATE FUNCTION campus.finance_writer() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
  AND user_id=campus.user_ctx() AND active AND coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin','Accounts Manager'])
$$;
REVOKE ALL ON FUNCTION campus.finance_reader(),campus.finance_writer() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.finance_reader(),campus.finance_writer() TO campus_api;

-- Indian financial years start on 1 April and are named by their starting year.
CREATE FUNCTION campus.fiscal_year(d date) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT extract(year FROM d)::int - CASE WHEN extract(month FROM d)<4 THEN 1 ELSE 0 END $$;

CREATE TABLE campus.accounts (
  school_id text NOT NULL REFERENCES campus.schools,
  code text NOT NULL CHECK(code ~ '^[0-9]{4}$'),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  type text NOT NULL CHECK(type IN ('Asset','Liability','Equity','Income','Expense')),
  system boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,code),
  CHECK(active OR NOT system)
);
CREATE UNIQUE INDEX account_names ON campus.accounts(school_id,lower(name));

CREATE TABLE campus.fiscal_years (
  school_id text NOT NULL REFERENCES campus.schools,
  year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  closing_entry uuid,
  PRIMARY KEY(school_id,year)
);

CREATE TABLE campus.voucher_counters (
  school_id text NOT NULL, series text NOT NULL, year integer NOT NULL,
  last integer NOT NULL CHECK(last>0),
  PRIMARY KEY(school_id,series,year),
  FOREIGN KEY(school_id,year) REFERENCES campus.fiscal_years
);

CREATE TABLE campus.journal_entries (
  school_id text NOT NULL,
  id uuid NOT NULL,
  series text NOT NULL,
  number integer NOT NULL CHECK(number>0),
  year integer NOT NULL,
  posted date NOT NULL,
  kind text NOT NULL,
  memo text NOT NULL CHECK(length(memo) BETWEEN 1 AND 300),
  voucher text NOT NULL GENERATED ALWAYS AS (series||'/'||year::text||'-'||lpad((mod(year+1,100))::text,2,'0')
    ||'/'||lpad(number::text,greatest(4,length(number::text)),'0')) STORED,
  actor text,
  reverses uuid,
  request_id uuid,
  payload_hash text,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,series,year,number),
  UNIQUE(school_id,reverses),
  UNIQUE(school_id,request_id),
  FOREIGN KEY(school_id,year) REFERENCES campus.fiscal_years,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,reverses) REFERENCES campus.journal_entries,
  CHECK(year=campus.fiscal_year(posted)),
  CHECK((series,kind) IN (('JV','Journal'),('FB','Fee bill'),('RC','Fee payment'),('CN','Concession'),
    ('RV','Reversal'),('CL','Year close'))),
  CHECK((kind='Reversal')=(reverses IS NOT NULL)),
  CHECK((request_id IS NULL)=(payload_hash IS NULL))
);
CREATE INDEX journal_dates ON campus.journal_entries(school_id,year,posted DESC,created DESC);
ALTER TABLE campus.fiscal_years ADD FOREIGN KEY(school_id,closing_entry) REFERENCES campus.journal_entries;

CREATE TABLE campus.journal_lines (
  school_id text NOT NULL,
  entry_id uuid NOT NULL,
  line smallint NOT NULL CHECK(line>0),
  account text NOT NULL,
  student_id uuid,
  debit bigint NOT NULL DEFAULT 0 CHECK(debit>=0),
  credit bigint NOT NULL DEFAULT 0 CHECK(credit>=0),
  PRIMARY KEY(school_id,entry_id,line),
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,account) REFERENCES campus.accounts,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  CHECK((debit=0)<>(credit=0))
);
CREATE INDEX journal_accounts ON campus.journal_lines(school_id,account);

-- Runs at commit, for every role that can create an entry.
CREATE FUNCTION campus.check_journal() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE entry uuid; n integer; difference bigint;
BEGIN
 IF TG_TABLE_NAME='journal_entries' THEN entry:=NEW.id; ELSE entry:=NEW.entry_id; END IF;
 SELECT count(*),coalesce(sum(debit-credit),0) INTO n,difference
 FROM campus.journal_lines WHERE school_id=NEW.school_id AND entry_id=entry;
 IF n<2 OR difference<>0 THEN
  RAISE EXCEPTION 'Journal debits and credits must match' USING ERRCODE='23514';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER balanced_entry AFTER INSERT ON campus.journal_entries
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION campus.check_journal();
CREATE CONSTRAINT TRIGGER balanced_lines AFTER INSERT ON campus.journal_lines
 DEFERRABLE INITIALLY DEFERRED FOR EACH ROW EXECUTE FUNCTION campus.check_journal();

CREATE FUNCTION campus.check_open_year() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT FROM campus.fiscal_years WHERE school_id=NEW.school_id AND year=NEW.year
   AND closing_entry IS NOT NULL) THEN
  RAISE EXCEPTION 'This financial year is closed' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER open_year BEFORE INSERT ON campus.journal_entries
 FOR EACH ROW EXECUTE FUNCTION campus.check_open_year();

CREATE TABLE campus.fee_plans (
  school_id text NOT NULL, id uuid NOT NULL,
  year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  grade integer NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE UNIQUE INDEX fee_plan_names ON campus.fee_plans(school_id,year,grade,lower(name));
CREATE TABLE campus.fee_plan_items (
  school_id text NOT NULL, plan_id uuid NOT NULL, line smallint NOT NULL CHECK(line>0),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  account text NOT NULL,
  amount integer NOT NULL CHECK(amount BETWEEN 1 AND 100000000),
  PRIMARY KEY(school_id,plan_id,line),
  FOREIGN KEY(school_id,plan_id) REFERENCES campus.fee_plans,
  FOREIGN KEY(school_id,account) REFERENCES campus.accounts
);
CREATE TABLE campus.fee_schedules (
  school_id text NOT NULL, id uuid NOT NULL, plan_id uuid NOT NULL,
  label text NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
  posted date NOT NULL, due date NOT NULL,
  students integer NOT NULL CHECK(students>0),
  total bigint NOT NULL CHECK(total>0),
  actor text NOT NULL, request_id uuid NOT NULL, payload_hash text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,request_id),
  FOREIGN KEY(school_id,plan_id) REFERENCES campus.fee_plans,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(due>=posted)
);
CREATE TABLE campus.fee_bills (
  school_id text NOT NULL, id uuid NOT NULL,
  student_id uuid NOT NULL, enrolment_id uuid NOT NULL,
  plan_id uuid, schedule_id uuid,
  -- The nominal charge raised by the existing admission workflow.
  admission_id uuid,
  label text NOT NULL, issued date NOT NULL, due date NOT NULL,
  amount bigint NOT NULL CHECK(amount>0),
  entry_id uuid NOT NULL, cancel_entry uuid,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,admission_id), UNIQUE(school_id,entry_id),
  FOREIGN KEY(school_id,student_id,enrolment_id) REFERENCES campus.annual_enrolments(school_id,student_id,id),
  FOREIGN KEY(school_id,plan_id) REFERENCES campus.fee_plans,
  FOREIGN KEY(school_id,schedule_id) REFERENCES campus.fee_schedules,
  FOREIGN KEY(school_id,admission_id) REFERENCES campus.invoices,
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,cancel_entry) REFERENCES campus.journal_entries,
  CHECK((admission_id IS NOT NULL AND plan_id IS NULL AND schedule_id IS NULL AND cancel_entry IS NULL)
    OR (admission_id IS NULL AND plan_id IS NOT NULL AND schedule_id IS NOT NULL)),
  CHECK(due>=issued)
);
-- A student can owe a plan's charge for a term once, unless the earlier bill was cancelled.
CREATE UNIQUE INDEX one_live_bill ON campus.fee_bills(school_id,plan_id,lower(label),enrolment_id)
 WHERE cancel_entry IS NULL;
CREATE INDEX student_bills ON campus.fee_bills(school_id,student_id);
CREATE TABLE campus.fee_bill_items (
  school_id text NOT NULL, bill_id uuid NOT NULL, line smallint NOT NULL,
  name text NOT NULL, account text NOT NULL, amount bigint NOT NULL CHECK(amount>0),
  PRIMARY KEY(school_id,bill_id,line),
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.fee_bills,
  FOREIGN KEY(school_id,account) REFERENCES campus.accounts
);
CREATE TABLE campus.fee_payments (
  school_id text NOT NULL, id uuid NOT NULL, bill_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Payment','Concession')),
  method text CHECK(method IN ('Cash','UPI','Bank transfer','Cheque')),
  reference text NOT NULL DEFAULT '' CHECK(length(reference)<=80),
  posted date NOT NULL,
  amount bigint NOT NULL CHECK(amount>0),
  entry_id uuid NOT NULL, reversal_entry uuid,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,entry_id),
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.fee_bills,
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,reversal_entry) REFERENCES campus.journal_entries,
  CHECK((kind='Payment')=(method IS NOT NULL))
);
CREATE INDEX bill_payments ON campus.fee_payments(school_id,bill_id);
CREATE UNIQUE INDEX payment_references ON campus.fee_payments(school_id,bill_id,method,lower(reference))
 WHERE kind='Payment' AND reference<>'' AND reversal_entry IS NULL;

CREATE VIEW campus.fee_balances WITH (security_invoker=true) AS
 SELECT b.school_id,b.id AS bill_id,b.admission_id,b.student_id,b.enrolment_id,b.entry_id,b.label,b.issued,b.due,
  b.cancel_entry IS NOT NULL AS cancelled,b.amount,p.paid,p.conceded,
  CASE WHEN b.cancel_entry IS NULL THEN b.amount-p.paid-p.conceded ELSE 0 END AS outstanding
 FROM campus.fee_bills b CROSS JOIN LATERAL (
  SELECT coalesce(sum(amount) FILTER(WHERE kind='Payment'),0)::bigint AS paid,
   coalesce(sum(amount) FILTER(WHERE kind='Concession'),0)::bigint AS conceded
  FROM campus.fee_payments x WHERE (x.school_id,x.bill_id)=(b.school_id,b.id) AND x.reversal_entry IS NULL
 ) p;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['accounts','fiscal_years','voucher_counters','journal_entries','journal_lines','fee_plans',
   'fee_plan_items','fee_schedules','fee_bills','fee_bill_items','fee_payments'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY finance_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_reader()))',t);
  EXECUTE format('CREATE POLICY finance_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['accounts','fiscal_years','voucher_counters','fee_plans','fee_bills','fee_payments'] LOOP
  EXECUTE format('CREATE POLICY finance_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
END $$;
CREATE POLICY own_entries ON campus.journal_entries AS RESTRICTIVE FOR INSERT TO campus_api
 WITH CHECK (actor=campus.user_ctx());
-- Lines join an entry only in the transaction that created it.
CREATE POLICY same_transaction ON campus.journal_lines AS RESTRICTIVE FOR INSERT TO campus_api WITH CHECK (
 EXISTS(SELECT FROM campus.journal_entries e WHERE (e.school_id,e.id)=(journal_lines.school_id,journal_lines.entry_id)
   AND e.created=now()));
-- A cancellation, reversal or closed year is final.
CREATE POLICY live_bill ON campus.fee_bills AS RESTRICTIVE FOR UPDATE TO campus_api
 USING (cancel_entry IS NULL) WITH CHECK (true);
CREATE POLICY live_payment ON campus.fee_payments AS RESTRICTIVE FOR UPDATE TO campus_api
 USING (reversal_entry IS NULL) WITH CHECK (true);
CREATE POLICY live_year ON campus.fiscal_years AS RESTRICTIVE FOR UPDATE TO campus_api
 USING (closing_entry IS NULL) WITH CHECK (true);

GRANT SELECT ON campus.accounts,campus.fiscal_years,campus.voucher_counters,campus.journal_entries,campus.journal_lines,
 campus.fee_plans,campus.fee_plan_items,campus.fee_schedules,campus.fee_bills,campus.fee_bill_items,campus.fee_payments,
 campus.fee_balances TO campus_api;
GRANT INSERT(school_id,code,name,type) ON campus.accounts TO campus_api;
GRANT UPDATE(name,active,version) ON campus.accounts TO campus_api;
GRANT INSERT(school_id,year),UPDATE(closing_entry) ON campus.fiscal_years TO campus_api;
GRANT INSERT,UPDATE(last) ON campus.voucher_counters TO campus_api;
GRANT INSERT(school_id,id,series,number,year,posted,kind,memo,actor,reverses,request_id,payload_hash) ON campus.journal_entries TO campus_api;
GRANT INSERT ON campus.journal_lines,campus.fee_plan_items,campus.fee_bill_items TO campus_api;
GRANT INSERT(school_id,id,year,grade,name,actor),UPDATE(active,version) ON campus.fee_plans TO campus_api;
GRANT INSERT(school_id,id,plan_id,label,posted,due,students,total,actor,request_id,payload_hash) ON campus.fee_schedules TO campus_api;
GRANT INSERT(school_id,id,student_id,enrolment_id,plan_id,schedule_id,label,issued,due,amount,entry_id),UPDATE(cancel_entry) ON campus.fee_bills TO campus_api;
GRANT INSERT(school_id,id,bill_id,kind,method,reference,posted,amount,entry_id),UPDATE(reversal_entry) ON campus.fee_payments TO campus_api;

-- Every school starts with a small chart that its finance owner can extend.
CREATE FUNCTION campus.create_school_accounts(target text) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO campus.accounts(school_id,code,name,type,system) SELECT target,code,name,type,system FROM (VALUES
  ('1000','Cash in hand','Asset',true),('1010','Bank account','Asset',true),('1200','Fees receivable','Asset',true),
  ('1500','Furniture and equipment','Asset',false),
  ('2000','Accounts payable','Liability',false),('2100','Statutory dues','Liability',false),
  ('3000','General fund','Equity',true),
  ('4000','Tuition fees','Income',false),('4010','Admission fees','Income',true),('4020','Transport fees','Income',false),
  ('4030','Examination fees','Income',false),('4090','Other income','Income',false),
  ('5000','Salaries','Expense',false),('5010','Teaching supplies','Expense',false),('5020','Rent and utilities','Expense',false),
  ('5030','Repairs and maintenance','Expense',false),('5900','Fee concessions','Expense',true),('5990','Other expenses','Expense',false)
 ) chart(code,name,type,system)
$$;
REVOKE ALL ON FUNCTION campus.create_school_accounts(text) FROM PUBLIC;
CREATE FUNCTION campus.create_chart() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN PERFORM campus.create_school_accounts(NEW.id); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION campus.create_chart() FROM PUBLIC;
CREATE TRIGGER create_chart AFTER INSERT ON campus.schools FOR EACH ROW EXECUTE FUNCTION campus.create_chart();
SELECT campus.create_school_accounts(id) FROM campus.schools;

-- Admissions are confirmed by CRM staff without ledger access, so these two postings run as the owner.
CREATE FUNCTION campus.post_system_entry(school text,target_series text,target_kind text,day date,text_memo text,
  debit_account text,credit_account text,student uuid,value bigint) RETURNS uuid
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE fy integer:=campus.fiscal_year(day); n integer; entry uuid:=gen_random_uuid();
BEGIN
 PERFORM pg_advisory_xact_lock(9,hashtext(school));
 INSERT INTO campus.fiscal_years(school_id,year) VALUES(school,fy) ON CONFLICT DO NOTHING;
 INSERT INTO campus.voucher_counters AS c(school_id,series,year,last) VALUES(school,target_series,fy,1)
  ON CONFLICT(school_id,series,year) DO UPDATE SET last=c.last+1 RETURNING last INTO n;
 INSERT INTO campus.journal_entries(school_id,id,series,number,year,posted,kind,memo,actor)
  VALUES(school,entry,target_series,n,fy,day,target_kind,text_memo,campus.user_ctx());
 INSERT INTO campus.journal_lines(school_id,entry_id,line,account,student_id,debit,credit)
  VALUES(school,entry,1,debit_account,CASE WHEN debit_account='1200' THEN student END,value,0),
        (school,entry,2,credit_account,CASE WHEN credit_account='1200' THEN student END,0,value);
 RETURN entry;
END $$;
REVOKE ALL ON FUNCTION campus.post_system_entry(text,text,text,date,text,text,text,uuid,bigint) FROM PUBLIC;

CREATE FUNCTION campus.bill_admission(school text,enrolment uuid,value bigint) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE pupil uuid; day date; bill uuid:=gen_random_uuid(); entry uuid;
BEGIN
 SELECT s.id,e.enrolled INTO STRICT pupil,day FROM campus.students s
  JOIN campus.enrolments e ON (e.school_id,e.id)=(s.school_id,s.origin_enrolment_id)
  WHERE s.school_id=school AND s.origin_enrolment_id=enrolment;
 entry:=campus.post_system_entry(school,'FB','Fee bill',day,'Admission fee','1200','4010',pupil,value);
 INSERT INTO campus.fee_bills(school_id,id,student_id,enrolment_id,admission_id,label,issued,due,amount,entry_id)
  VALUES(school,bill,pupil,enrolment,enrolment,'Admission',day,day,value,entry);
 INSERT INTO campus.fee_bill_items(school_id,bill_id,line,name,account,amount)
  VALUES(school,bill,1,'Admission fee','4010',value);
END $$;
REVOKE ALL ON FUNCTION campus.bill_admission(text,uuid,bigint) FROM PUBLIC;

CREATE FUNCTION campus.settle_admission(school text,enrolment uuid,day date) RETURNS void
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
DECLARE bill record; entry uuid;
BEGIN
 PERFORM pg_advisory_xact_lock(9,hashtext(school));
 SELECT b.bill_id,b.student_id,b.outstanding INTO STRICT bill FROM campus.fee_balances b
  WHERE b.school_id=school AND b.admission_id=enrolment;
 IF bill.outstanding>0 THEN
  entry:=campus.post_system_entry(school,'RC','Fee payment',day,'Admission fee received','1000','1200',bill.student_id,bill.outstanding);
  INSERT INTO campus.fee_payments(school_id,id,bill_id,kind,method,posted,amount,entry_id)
   VALUES(school,gen_random_uuid(),bill.bill_id,'Payment','Cash',day,bill.outstanding,entry);
 END IF;
END $$;
REVOKE ALL ON FUNCTION campus.settle_admission(text,uuid,date) FROM PUBLIC;

CREATE FUNCTION campus.post_admission_invoice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN PERFORM campus.bill_admission(NEW.school_id,NEW.enrolment_id,NEW.amount); RETURN NEW; END $$;
CREATE FUNCTION campus.post_admission_receipt() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN PERFORM campus.settle_admission(NEW.school_id,NEW.enrolment_id,NEW.issued::date); RETURN NEW; END $$;
REVOKE ALL ON FUNCTION campus.post_admission_invoice(),campus.post_admission_receipt() FROM PUBLIC;
CREATE TRIGGER post_admission_invoice AFTER INSERT ON campus.invoices
 FOR EACH ROW EXECUTE FUNCTION campus.post_admission_invoice();
CREATE TRIGGER post_admission_receipt AFTER INSERT ON campus.receipts
 FOR EACH ROW EXECUTE FUNCTION campus.post_admission_receipt();

-- Bring existing demo charges and receipts into the ledger. The triggers hold off concurrent writes.
DO $$
DECLARE r record;
BEGIN
 FOR r IN SELECT i.* FROM campus.invoices i JOIN campus.enrolments e
   ON (e.school_id,e.id)=(i.school_id,i.enrolment_id) ORDER BY i.school_id,e.enrolled,e.admission_no LOOP
  PERFORM campus.bill_admission(r.school_id,r.enrolment_id,r.amount);
 END LOOP;
 FOR r IN SELECT * FROM campus.receipts ORDER BY school_id,issued,enrolment_id LOOP
  PERFORM campus.settle_admission(r.school_id,r.enrolment_id,r.issued::date);
 END LOOP;
END $$;
-- Check the imported entries now, so a later migration can alter these tables in the same run.
SET CONSTRAINTS ALL IMMEDIATE;
SET CONSTRAINTS ALL DEFERRED;
