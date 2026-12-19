-- Suppliers, purchase orders and bills, stock and school assets. Amounts are integer paise.
CREATE TABLE campus.suppliers (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  phone text NOT NULL DEFAULT '' CHECK(length(phone)<=20),
  email text NOT NULL DEFAULT '' CHECK(length(email)<=120),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id)
);
CREATE UNIQUE INDEX supplier_names ON campus.suppliers(school_id,lower(name));
CREATE TABLE campus.stock_items (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  code text NOT NULL CHECK(code ~ '^[A-Z0-9][A-Z0-9/-]{0,19}$'),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  unit text NOT NULL CHECK(length(unit) BETWEEN 1 AND 20),
  -- Show the item as low at or below this quantity. Zero turns the warning off.
  reorder_at integer NOT NULL DEFAULT 0 CHECK(reorder_at BETWEEN 0 AND 1000000),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,code)
);
CREATE UNIQUE INDEX stock_item_names ON campus.stock_items(school_id,lower(name));

CREATE TABLE campus.purchase_orders (
  school_id text NOT NULL, id uuid NOT NULL, supplier_id uuid NOT NULL,
  year integer NOT NULL, number integer NOT NULL CHECK(number>0),
  voucher text NOT NULL GENERATED ALWAYS AS ('PO/'||year::text||'-'||lpad((mod(year+1,100))::text,2,'0')
    ||'/'||lpad(number::text,greatest(4,length(number::text)),'0')) STORED,
  ordered date NOT NULL, expected date,
  status text NOT NULL DEFAULT 'Open' CHECK(status IN ('Open','Closed','Cancelled')),
  actor text NOT NULL, payload_hash text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,year,number), UNIQUE(school_id,id,supplier_id),
  FOREIGN KEY(school_id,supplier_id) REFERENCES campus.suppliers,
  FOREIGN KEY(school_id,year) REFERENCES campus.fiscal_years,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(year=campus.fiscal_year(ordered)), CHECK(expected>=ordered)
);
CREATE TABLE campus.purchase_order_lines (
  school_id text NOT NULL, order_id uuid NOT NULL, line smallint NOT NULL CHECK(line>0),
  kind text NOT NULL CHECK(kind IN ('Stock','Asset','Expense')),
  item_id uuid, account text NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
  rate bigint NOT NULL CHECK(rate>0),
  PRIMARY KEY(school_id,order_id,line),
  FOREIGN KEY(school_id,order_id) REFERENCES campus.purchase_orders,
  FOREIGN KEY(school_id,item_id) REFERENCES campus.stock_items,
  FOREIGN KEY(school_id,account) REFERENCES campus.accounts,
  CHECK((kind='Stock')=(item_id IS NOT NULL))
);

-- A supplier bill records what arrived and what the school owes for it.
CREATE TABLE campus.supplier_bills (
  school_id text NOT NULL, id uuid NOT NULL, supplier_id uuid NOT NULL, order_id uuid,
  bill_no text NOT NULL CHECK(length(bill_no) BETWEEN 1 AND 40),
  posted date NOT NULL, due date NOT NULL,
  amount bigint NOT NULL CHECK(amount>0),
  entry_id uuid NOT NULL, cancel_entry uuid,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,entry_id), UNIQUE(school_id,id,order_id),
  FOREIGN KEY(school_id,supplier_id) REFERENCES campus.suppliers,
  FOREIGN KEY(school_id,order_id,supplier_id) REFERENCES campus.purchase_orders(school_id,id,supplier_id),
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,cancel_entry) REFERENCES campus.journal_entries,
  CHECK(due>=posted)
);
-- Stops the same paper bill being entered twice.
CREATE UNIQUE INDEX one_supplier_bill ON campus.supplier_bills(school_id,supplier_id,lower(bill_no)) WHERE cancel_entry IS NULL;
CREATE INDEX bills_by_order ON campus.supplier_bills(school_id,order_id);
CREATE TABLE campus.supplier_bill_lines (
  school_id text NOT NULL, bill_id uuid NOT NULL, line smallint NOT NULL CHECK(line>0),
  order_id uuid, order_line smallint,
  kind text NOT NULL CHECK(kind IN ('Stock','Asset','Expense')),
  item_id uuid, account text NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 1000000),
  rate bigint NOT NULL CHECK(rate>0),
  PRIMARY KEY(school_id,bill_id,line), UNIQUE(school_id,bill_id,order_line),
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.supplier_bills,
  FOREIGN KEY(school_id,bill_id,order_id) REFERENCES campus.supplier_bills(school_id,id,order_id),
  FOREIGN KEY(school_id,order_id,order_line) REFERENCES campus.purchase_order_lines,
  FOREIGN KEY(school_id,item_id) REFERENCES campus.stock_items,
  FOREIGN KEY(school_id,account) REFERENCES campus.accounts,
  CHECK((kind='Stock')=(item_id IS NOT NULL)), CHECK((order_id IS NULL)=(order_line IS NULL))
);
CREATE INDEX bill_lines_by_order ON campus.supplier_bill_lines(school_id,order_id,order_line);
CREATE TABLE campus.supplier_payments (
  school_id text NOT NULL, id uuid NOT NULL, bill_id uuid NOT NULL,
  method text NOT NULL CHECK(method IN ('Cash','UPI','Bank transfer','Cheque')),
  reference text NOT NULL DEFAULT '' CHECK(length(reference)<=80),
  posted date NOT NULL, amount bigint NOT NULL CHECK(amount>0),
  entry_id uuid NOT NULL, reversal_entry uuid,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,entry_id),
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.supplier_bills,
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,reversal_entry) REFERENCES campus.journal_entries
);
CREATE INDEX payments_by_bill ON campus.supplier_payments(school_id,bill_id);
CREATE VIEW campus.supplier_balances WITH (security_invoker=true) AS
 SELECT b.school_id,b.id AS bill_id,b.cancel_entry IS NOT NULL AS cancelled,p.paid,
  CASE WHEN b.cancel_entry IS NULL THEN b.amount-p.paid ELSE 0 END AS outstanding
 FROM campus.supplier_bills b CROSS JOIN LATERAL (
  SELECT coalesce(sum(amount),0)::bigint AS paid FROM campus.supplier_payments x
  WHERE (x.school_id,x.bill_id)=(b.school_id,b.id) AND x.reversal_entry IS NULL) p;

-- Each movement keeps the quantity and value left, so stock can never go below zero.
CREATE TABLE campus.stock_movements (
  school_id text NOT NULL, item_id uuid NOT NULL, seq integer NOT NULL CHECK(seq>0), id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Opening','Purchase','Issue','Count','Reversal')),
  posted date NOT NULL,
  quantity integer NOT NULL CHECK(quantity<>0), value bigint NOT NULL CHECK(value*sign(quantity)>0),
  balance_quantity integer NOT NULL CHECK(balance_quantity>=0),
  balance_value bigint NOT NULL CHECK(balance_value>=0),
  note text NOT NULL CHECK(length(note) BETWEEN 2 AND 200),
  bill_id uuid, entry_id uuid NOT NULL, reverses uuid,
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,item_id,seq), UNIQUE(school_id,id), UNIQUE(school_id,reverses),
  FOREIGN KEY(school_id,item_id) REFERENCES campus.stock_items,
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.supplier_bills,
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,reverses) REFERENCES campus.stock_movements(school_id,id),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(balance_quantity>0 OR balance_value=0),
  CHECK((kind='Reversal')=(reverses IS NOT NULL)), CHECK(kind<>'Purchase' OR bill_id IS NOT NULL)
);

CREATE TABLE campus.assets (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  number integer NOT NULL CHECK(number>0),
  code text NOT NULL GENERATED ALWAYS AS ('FA-'||lpad(number::text,greatest(4,length(number::text)),'0')) STORED,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  location text NOT NULL DEFAULT '' CHECK(length(location)<=80),
  acquired date NOT NULL,
  cost bigint NOT NULL CHECK(cost>0),
  salvage bigint NOT NULL DEFAULT 0,
  -- Straight-line depreciation starts once the useful life is known.
  life_months smallint CHECK(life_months BETWEEN 1 AND 600),
  -- Depreciation charged before the asset was entered here.
  opening bigint NOT NULL DEFAULT 0 CHECK(opening>=0),
  bill_id uuid, entry_id uuid,
  status text NOT NULL DEFAULT 'In use' CHECK(status IN ('In use','Sold','Scrapped','Cancelled')),
  disposed date, proceeds bigint CHECK(proceeds>=0), disposal_entry uuid,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,number),
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.supplier_bills,
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,disposal_entry) REFERENCES campus.journal_entries,
  CHECK((bill_id IS NULL)<>(entry_id IS NULL)), CHECK(salvage BETWEEN 0 AND cost), CHECK(opening<=cost-salvage),
  CHECK((status IN ('Sold','Scrapped'))=(disposal_entry IS NOT NULL)),
  CHECK((disposal_entry IS NULL)=(disposed IS NULL)), CHECK((disposal_entry IS NULL)=(proceeds IS NULL)),
  CHECK(disposed>=acquired)
);
CREATE INDEX assets_by_bill ON campus.assets(school_id,bill_id);
CREATE TABLE campus.depreciation_runs (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  upto date NOT NULL CHECK(extract(day FROM upto+1)=1),
  assets integer NOT NULL CHECK(assets>0), total bigint NOT NULL CHECK(total>0),
  entry_id uuid NOT NULL, reversal_entry uuid,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,entry_id),
  FOREIGN KEY(school_id,entry_id) REFERENCES campus.journal_entries,
  FOREIGN KEY(school_id,reversal_entry) REFERENCES campus.journal_entries
);
CREATE UNIQUE INDEX one_live_depreciation ON campus.depreciation_runs(school_id,upto) WHERE reversal_entry IS NULL;
CREATE TABLE campus.depreciation_lines (
  school_id text NOT NULL, run_id uuid NOT NULL, asset_id uuid NOT NULL, amount bigint NOT NULL CHECK(amount>0),
  PRIMARY KEY(school_id,run_id,asset_id),
  FOREIGN KEY(school_id,run_id) REFERENCES campus.depreciation_runs,
  FOREIGN KEY(school_id,asset_id) REFERENCES campus.assets
);
CREATE INDEX depreciation_by_asset ON campus.depreciation_lines(school_id,asset_id);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['suppliers','stock_items','purchase_orders','purchase_order_lines','supplier_bills',
   'supplier_bill_lines','supplier_payments','stock_movements','assets','depreciation_runs','depreciation_lines'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY finance_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_reader()))',t);
  EXECUTE format('CREATE POLICY finance_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['suppliers','stock_items','purchase_orders','supplier_bills','supplier_payments','assets','depreciation_runs'] LOOP
  EXECUTE format('CREATE POLICY finance_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['purchase_orders','stock_movements'] LOOP
  EXECUTE format('CREATE POLICY own_work ON campus.%I AS RESTRICTIVE FOR INSERT TO campus_api
    WITH CHECK (actor=campus.user_ctx())',t);
 END LOOP;
END $$;
-- A cancellation or reversal is final.
CREATE POLICY live_order ON campus.purchase_orders AS RESTRICTIVE FOR UPDATE TO campus_api USING (status='Open') WITH CHECK (true);
CREATE POLICY live_bill ON campus.supplier_bills AS RESTRICTIVE FOR UPDATE TO campus_api USING (cancel_entry IS NULL) WITH CHECK (true);
CREATE POLICY live_payment ON campus.supplier_payments AS RESTRICTIVE FOR UPDATE TO campus_api USING (reversal_entry IS NULL) WITH CHECK (true);
CREATE POLICY live_run ON campus.depreciation_runs AS RESTRICTIVE FOR UPDATE TO campus_api USING (reversal_entry IS NULL) WITH CHECK (true);
CREATE POLICY live_asset ON campus.assets AS RESTRICTIVE FOR UPDATE TO campus_api USING (status<>'Cancelled') WITH CHECK (true);

GRANT SELECT ON campus.suppliers,campus.stock_items,campus.purchase_orders,campus.purchase_order_lines,campus.supplier_bills,
 campus.supplier_bill_lines,campus.supplier_payments,campus.supplier_balances,campus.stock_movements,campus.assets,
 campus.depreciation_runs,campus.depreciation_lines TO campus_api;
GRANT INSERT(school_id,id,name,phone,email,active),UPDATE(name,phone,email,active,version) ON campus.suppliers TO campus_api;
GRANT INSERT(school_id,id,code,name,unit,reorder_at,active),UPDATE(code,name,unit,reorder_at,active,version) ON campus.stock_items TO campus_api;
GRANT INSERT(school_id,id,supplier_id,year,number,ordered,expected,actor,payload_hash),UPDATE(status) ON campus.purchase_orders TO campus_api;
GRANT INSERT ON campus.purchase_order_lines,campus.supplier_bill_lines,campus.depreciation_lines TO campus_api;
GRANT INSERT(school_id,id,supplier_id,order_id,bill_no,posted,due,amount,entry_id),UPDATE(cancel_entry) ON campus.supplier_bills TO campus_api;
GRANT INSERT(school_id,id,bill_id,method,reference,posted,amount,entry_id),UPDATE(reversal_entry) ON campus.supplier_payments TO campus_api;
GRANT INSERT(school_id,item_id,seq,id,kind,posted,quantity,value,balance_quantity,balance_value,note,bill_id,entry_id,reverses,actor)
 ON campus.stock_movements TO campus_api;
GRANT INSERT(school_id,id,number,name,location,acquired,cost,salvage,life_months,opening,bill_id,entry_id),
 UPDATE(name,location,salvage,life_months,status,disposed,proceeds,disposal_entry,version) ON campus.assets TO campus_api;
GRANT INSERT(school_id,id,upto,assets,total,entry_id),UPDATE(reversal_entry) ON campus.depreciation_runs TO campus_api;

ALTER TABLE campus.journal_entries DROP CONSTRAINT journal_series;
ALTER TABLE campus.journal_entries ADD CONSTRAINT journal_series CHECK((series,kind) IN (('JV','Journal'),('FB','Fee bill'),
 ('RC','Fee payment'),('CN','Concession'),('RV','Reversal'),('CL','Year close'),('PR','Payroll'),('PY','Salary payment'),
 ('SB','Supplier bill'),('SP','Supplier payment'),('ST','Stock'),('FA','Asset'),('DP','Depreciation')));
DO $$
BEGIN
 IF EXISTS(SELECT FROM campus.accounts WHERE code IN ('1300','1590','5040','5050','5060')
   OR lower(name) IN ('stock in hand','accumulated depreciation','depreciation','gain or loss on assets','stock adjustments')) THEN
  RAISE EXCEPTION 'An account already uses code 1300, 1590, 5040, 5050 or 5060, or one of their names. Rename it before upgrading.';
 END IF;
END $$;
CREATE FUNCTION campus.supply_accounts(target text) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO campus.accounts(school_id,code,name,type,system) VALUES
  (target,'1300','Stock in hand','Asset',true),(target,'1590','Accumulated depreciation','Asset',true),
  (target,'5040','Depreciation','Expense',true),(target,'5050','Gain or loss on assets','Expense',true),
  (target,'5060','Stock adjustments','Expense',true);
 UPDATE campus.accounts SET system=true,active=true WHERE school_id=target AND code IN ('1500','2000');
$$;
REVOKE ALL ON FUNCTION campus.supply_accounts(text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION campus.create_chart() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.create_school_accounts(NEW.id);
 PERFORM campus.payroll_accounts(NEW.id);
 PERFORM campus.supply_accounts(NEW.id);
 RETURN NEW;
END $$;
SELECT campus.supply_accounts(id) FROM campus.schools;
