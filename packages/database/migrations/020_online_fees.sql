-- Online fee collection: instalments, late fees, receipts across several bills,
-- payment gateway orders with signed callbacks, and refunds. Amounts are integer paise.

-- Money taken by the gateway sits in a clearing account until the gateway settles to the bank.
-- Money received above what the chosen bills still owe is held as an advance until it is refunded.
DO $$
BEGIN
 IF EXISTS(SELECT FROM campus.accounts WHERE code IN ('1020','2300','4050')
   OR lower(name) IN ('payment gateway','fee advances','late fees')) THEN
  RAISE EXCEPTION 'An account already uses code 1020, 2300 or 4050, or one of their names. Rename it before upgrading.';
 END IF;
END $$;
CREATE FUNCTION campus.online_fee_accounts(target text) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO campus.accounts(school_id,code,name,type,system) VALUES
  (target,'1020','Payment gateway','Asset',false),(target,'2300','Fee advances','Liability',true),
  (target,'4050','Late fees','Income',false);
$$;
REVOKE ALL ON FUNCTION campus.online_fee_accounts(text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION campus.create_chart() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.create_school_accounts(NEW.id);
 PERFORM campus.payroll_accounts(NEW.id);
 PERFORM campus.supply_accounts(NEW.id);
 PERFORM campus.online_fee_accounts(NEW.id);
 RETURN NEW;
END $$;
SELECT campus.online_fee_accounts(id) FROM campus.schools;

ALTER TABLE campus.journal_entries DROP CONSTRAINT journal_series;
ALTER TABLE campus.journal_entries ADD CONSTRAINT journal_series CHECK((series,kind) IN (('JV','Journal'),('FB','Fee bill'),
 ('RC','Fee payment'),('CN','Concession'),('RV','Reversal'),('CL','Year close'),('PR','Payroll'),('PY','Salary payment'),
 ('SB','Supplier bill'),('SP','Supplier payment'),('ST','Stock'),('FA','Asset'),('DP','Depreciation'),('RF','Refund')));

-- Instalments split a plan's charges by share. Shares are basis points and add up to 10000.
CREATE TABLE campus.fee_instalments (
  school_id text NOT NULL, plan_id uuid NOT NULL, line smallint NOT NULL CHECK(line BETWEEN 1 AND 12),
  label text NOT NULL CHECK(length(label) BETWEEN 1 AND 60),
  due date NOT NULL,
  share integer NOT NULL CHECK(share BETWEEN 1 AND 10000),
  PRIMARY KEY(school_id,plan_id,line),
  FOREIGN KEY(school_id,plan_id) REFERENCES campus.fee_plans
);
CREATE UNIQUE INDEX instalment_labels ON campus.fee_instalments(school_id,plan_id,lower(label));

-- A flat late fee charged once per bill when it is still unpaid this many days after its due date.
ALTER TABLE campus.fee_plans ADD COLUMN late_fee integer CHECK(late_fee BETWEEN 1 AND 10000000),
 ADD COLUMN late_after integer NOT NULL DEFAULT 0 CHECK(late_after BETWEEN 0 AND 365),
 ADD CONSTRAINT late_rule CHECK(late_fee IS NOT NULL OR late_after=0);
ALTER TABLE campus.fee_bills ADD COLUMN late_for uuid,
 ADD FOREIGN KEY(school_id,late_for) REFERENCES campus.fee_bills;
CREATE UNIQUE INDEX one_late_fee ON campus.fee_bills(school_id,late_for) WHERE cancel_entry IS NULL AND late_for IS NOT NULL;

-- One receipt can settle several bills, for one student or for brothers and sisters.
CREATE TABLE campus.fee_receipts (
  school_id text NOT NULL, id uuid NOT NULL,
  method text NOT NULL CHECK(method IN ('Cash','UPI','Bank transfer','Cheque','Online')),
  reference text NOT NULL DEFAULT '' CHECK(length(reference)<=80),
  posted date NOT NULL,
  amount bigint NOT NULL CHECK(amount>0),
  -- Received above what the bills owed, held in Fee advances.
  advance bigint NOT NULL DEFAULT 0 CHECK(advance>=0 AND advance<=amount),
  advance_refunded bigint NOT NULL DEFAULT 0 CHECK(advance_refunded>=0 AND advance_refunded<=advance),
  entry_id uuid NOT NULL, reversal_entry uuid,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,entry_id),
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,reversal_entry) REFERENCES campus.journal_entries
);
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.fee_payments'::regclass
  AND contype='u' AND pg_get_constraintdef(oid)='UNIQUE (school_id, entry_id)';
 EXECUTE format('ALTER TABLE campus.fee_payments DROP CONSTRAINT %I',c);
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.fee_payments'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%Cheque%';
 EXECUTE format('ALTER TABLE campus.fee_payments DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.fee_payments ADD CONSTRAINT payment_method
  CHECK(method IN ('Cash','UPI','Bank transfer','Cheque','Online')),
 ADD COLUMN receipt_id uuid,
 ADD FOREIGN KEY(school_id,receipt_id) REFERENCES campus.fee_receipts;
CREATE INDEX receipt_payments ON campus.fee_payments(school_id,receipt_id) WHERE receipt_id IS NOT NULL;
-- An entry belongs to one bill unless a receipt splits it.
CREATE UNIQUE INDEX one_payment_entry ON campus.fee_payments(school_id,entry_id) WHERE receipt_id IS NULL;
CREATE UNIQUE INDEX one_receipt_bill ON campus.fee_payments(school_id,receipt_id,bill_id) WHERE receipt_id IS NOT NULL;

-- A request to pay through the gateway. The allocation is fixed when the order is created.
CREATE TABLE campus.payment_orders (
  school_id text NOT NULL, id uuid NOT NULL,
  gateway text NOT NULL CHECK(gateway IN ('Razorpay','Sandbox')),
  gateway_order text NOT NULL CHECK(length(gateway_order) BETWEEN 1 AND 60),
  amount bigint NOT NULL CHECK(amount BETWEEN 100 AND 2000000000),
  currency text NOT NULL DEFAULT 'INR' CHECK(currency='INR'),
  allocations jsonb NOT NULL CHECK(jsonb_typeof(allocations)='array' AND jsonb_array_length(allocations) BETWEEN 1 AND 20),
  status text NOT NULL DEFAULT 'Created' CHECK(status IN ('Created','Paid','Failed','Review','Refunded')),
  note text NOT NULL DEFAULT '' CHECK(length(note)<=200),
  gateway_payment text CHECK(length(gateway_payment) BETWEEN 1 AND 60),
  receipt_id uuid,
  created_by text NOT NULL,
  request_id uuid NOT NULL, payload_hash text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(), paid timestamptz,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,request_id), UNIQUE(gateway,gateway_order), UNIQUE(gateway,gateway_payment),
  FOREIGN KEY(school_id,created_by) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,receipt_id) REFERENCES campus.fee_receipts,
  CHECK((status IN ('Paid','Refunded'))=(receipt_id IS NOT NULL))
);
CREATE INDEX order_dates ON campus.payment_orders(school_id,created DESC);

CREATE TABLE campus.payment_refunds (
  school_id text NOT NULL, id uuid NOT NULL, order_id uuid NOT NULL,
  scope text NOT NULL CHECK(scope IN ('Full','Advance')),
  amount bigint NOT NULL CHECK(amount>0),
  reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 200),
  gateway_refund text NOT NULL CHECK(length(gateway_refund) BETWEEN 1 AND 60),
  status text NOT NULL CHECK(status IN ('Pending','Processed','Failed')),
  entry_id uuid NOT NULL,
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,entry_id),
  FOREIGN KEY(school_id,order_id) REFERENCES campus.payment_orders,
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE UNIQUE INDEX gateway_refunds ON campus.payment_refunds(school_id,gateway_refund);
CREATE UNIQUE INDEX one_full_refund ON campus.payment_refunds(school_id,order_id) WHERE scope='Full';

-- Each signed gateway event is handled once. Replays return the earlier outcome.
CREATE TABLE campus.gateway_events (
  school_id text NOT NULL, gateway text NOT NULL, event_id text NOT NULL CHECK(length(event_id) BETWEEN 1 AND 80),
  kind text NOT NULL CHECK(length(kind) BETWEEN 1 AND 60),
  outcome text NOT NULL CHECK(length(outcome) BETWEEN 1 AND 200),
  received timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,gateway,event_id),
  FOREIGN KEY(school_id) REFERENCES campus.schools
);

-- The open bills of the children this sign-in may pay for, as a parent.
CREATE FUNCTION campus.family_open_bills() RETURNS TABLE(bill_id uuid, student_id uuid, label text, outstanding bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT b.bill_id,b.student_id,b.label,b.outstanding FROM campus.fee_balances b
 WHERE b.school_id=campus.school_ctx() AND NOT b.cancelled AND b.outstanding>0
  AND b.student_id IN (SELECT f.student_id FROM campus.family_students() f WHERE f.relationship IS NOT NULL)
$$;
CREATE FUNCTION campus.family_owns_bills(allocations jsonb) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT NOT EXISTS(SELECT FROM jsonb_array_elements(allocations) a
  WHERE (a->>'bill')::uuid NOT IN (SELECT bill_id FROM campus.family_open_bills()))
$$;
-- A family sees its own orders, with no staff or ledger detail.
CREATE FUNCTION campus.family_orders() RETURNS TABLE(id uuid, gateway text, amount bigint, status text, created timestamptz,
 paid timestamptz, bills jsonb, refunded bigint)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT o.id,o.gateway,o.amount,o.status,o.created,o.paid,o.allocations,
  (SELECT coalesce(sum(r.amount),0)::bigint FROM campus.payment_refunds r WHERE (r.school_id,r.order_id)=(o.school_id,o.id)
    AND r.status<>'Failed')
 FROM campus.payment_orders o WHERE o.school_id=campus.school_ctx() AND o.created_by=campus.user_ctx()
 ORDER BY o.created DESC LIMIT 20
$$;
REVOKE ALL ON FUNCTION campus.family_open_bills(),campus.family_owns_bills(jsonb),campus.family_orders() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_open_bills(),campus.family_owns_bills(jsonb),campus.family_orders() TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['fee_instalments','fee_receipts','payment_orders','payment_refunds','gateway_events'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY finance_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_reader()))',t);
  EXECUTE format('CREATE POLICY finance_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['fee_receipts','payment_orders','payment_refunds'] LOOP
  EXECUTE format('CREATE POLICY finance_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
END $$;
-- A parent creates an order only for their own children's open bills, and reads only their own orders.
CREATE POLICY family_order ON campus.payment_orders FOR INSERT TO campus_api WITH CHECK (
 school_id=campus.school_ctx() AND created_by=campus.user_ctx() AND (SELECT campus.family_only())
 AND campus.family_owns_bills(allocations));
CREATE POLICY family_read ON campus.payment_orders FOR SELECT TO campus_api USING (
 school_id=campus.school_ctx() AND created_by=campus.user_ctx());
CREATE POLICY live_receipt ON campus.fee_receipts AS RESTRICTIVE FOR UPDATE TO campus_api
 USING (reversal_entry IS NULL) WITH CHECK (true);

GRANT SELECT ON campus.fee_instalments,campus.fee_receipts,campus.payment_orders,campus.payment_refunds,campus.gateway_events
 TO campus_api;
GRANT INSERT ON campus.fee_instalments,campus.gateway_events TO campus_api;
GRANT INSERT(late_fee,late_after) ON campus.fee_plans TO campus_api;
GRANT INSERT(late_for) ON campus.fee_bills TO campus_api;
GRANT INSERT(receipt_id) ON campus.fee_payments TO campus_api;
GRANT INSERT(school_id,id,method,reference,posted,amount,advance,entry_id),UPDATE(advance_refunded,reversal_entry)
 ON campus.fee_receipts TO campus_api;
GRANT INSERT(school_id,id,gateway,gateway_order,amount,allocations,created_by,request_id,payload_hash),
 UPDATE(status,note,gateway_payment,receipt_id,paid) ON campus.payment_orders TO campus_api;
GRANT INSERT(school_id,id,order_id,scope,amount,reason,gateway_refund,status,entry_id,actor),UPDATE(status)
 ON campus.payment_refunds TO campus_api;
