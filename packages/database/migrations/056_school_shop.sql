-- Uniforms and books sold to students through their fee bills. Amounts are integer paise.
DO $$
BEGIN
 IF EXISTS(SELECT FROM campus.accounts WHERE code IN ('4060','5070')
   OR lower(name) IN ('uniform and book sales','cost of uniforms and books')) THEN
  RAISE EXCEPTION 'An account already uses code 4060 or 5070, or one of their names. Rename it before upgrading.';
 END IF;
END $$;
CREATE FUNCTION campus.shop_accounts(target text) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO campus.accounts(school_id,code,name,type,system) VALUES
  (target,'4060','Uniform and book sales','Income',true),
  (target,'5070','Cost of uniforms and books','Expense',true);
$$;
REVOKE ALL ON FUNCTION campus.shop_accounts(text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION campus.create_chart() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.create_school_accounts(NEW.id);
 PERFORM campus.payroll_accounts(NEW.id);
 PERFORM campus.supply_accounts(NEW.id);
 PERFORM campus.online_fee_accounts(NEW.id);
 PERFORM campus.shop_accounts(NEW.id);
 RETURN NEW;
END $$;
SELECT campus.shop_accounts(id) FROM campus.schools;

-- What the school sells, such as a school shirt. Each size is its own stock item with its own price.
CREATE TABLE campus.sale_products (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 60),
  kind text NOT NULL CHECK(kind IN ('Uniform','Book','Other')),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  -- The last change saved, so sending it again is not a conflict.
  payload_hash text NOT NULL,
  PRIMARY KEY(school_id,id)
);
CREATE UNIQUE INDEX sale_product_names ON campus.sale_products(school_id,lower(name));
ALTER TABLE campus.stock_items ADD COLUMN product_id uuid,
 ADD COLUMN size text NOT NULL DEFAULT '' CHECK(length(size)<=16),
 ADD COLUMN price bigint CHECK(price BETWEEN 1 AND 100000000),
 ADD FOREIGN KEY(school_id,product_id) REFERENCES campus.sale_products,
 ADD CONSTRAINT sold_item CHECK((product_id IS NULL)=(price IS NULL) AND (product_id IS NOT NULL OR size=''));
CREATE UNIQUE INDEX product_sizes ON campus.stock_items(school_id,product_id,lower(size)) WHERE product_id IS NOT NULL;

-- What a student collects for one charge of a fee plan. The size is chosen when it is handed over.
CREATE TABLE campus.fee_plan_goods (
  school_id text NOT NULL, plan_id uuid NOT NULL, item_line smallint NOT NULL,
  product_id uuid NOT NULL,
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 100),
  PRIMARY KEY(school_id,plan_id,item_line,product_id),
  FOREIGN KEY(school_id,plan_id,item_line) REFERENCES campus.fee_plan_items,
  FOREIGN KEY(school_id,product_id) REFERENCES campus.sale_products
);
-- What a student is owed or has collected on one bill.
CREATE TABLE campus.fee_bill_goods (
  school_id text NOT NULL, id uuid NOT NULL, bill_id uuid NOT NULL, line smallint NOT NULL CHECK(line>0),
  product_id uuid NOT NULL,
  -- The size sold. Empty for a fee plan until the goods are handed over.
  item_id uuid,
  quantity integer NOT NULL CHECK(quantity BETWEEN 1 AND 2000),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,bill_id,line),
  FOREIGN KEY(school_id,bill_id) REFERENCES campus.fee_bills,
  FOREIGN KEY(school_id,product_id) REFERENCES campus.sale_products,
  FOREIGN KEY(school_id,item_id) REFERENCES campus.stock_items
);

DO $$
DECLARE c text; t text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.stock_movements'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%Opening%';
 EXECUTE format('ALTER TABLE campus.stock_movements DROP CONSTRAINT %I',c);
 -- A sale is an ordinary fee bill from the school shop instead of a plan, a bus or a hostel.
 FOREACH t IN ARRAY ARRAY['fee_schedules','fee_bills'] LOOP
  SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid=('campus.'||t)::regclass
   AND contype='c' AND pg_get_constraintdef(oid) LIKE '%Hostel%';
  EXECUTE format('ALTER TABLE campus.%I DROP CONSTRAINT %I',t,c);
  EXECUTE format('ALTER TABLE campus.%I ADD CONSTRAINT %I CHECK(service IN (''Transport'',''Hostel'',''Shop''))',t,t||'_service');
 END LOOP;
END $$;
ALTER TABLE campus.stock_movements ADD COLUMN goods_id uuid,
 ADD FOREIGN KEY(school_id,goods_id) REFERENCES campus.fee_bill_goods,
 ADD CONSTRAINT movement_kind CHECK(kind IN ('Opening','Purchase','Issue','Count','Reversal','Sale','Return')),
 ADD CONSTRAINT movement_goods CHECK((goods_id IS NOT NULL)=(kind IN ('Sale','Return')));
CREATE INDEX movements_by_goods ON campus.stock_movements(school_id,goods_id) WHERE goods_id IS NOT NULL;
-- A student can buy again on the same day, so shop bills may share a name.
DROP INDEX campus.one_live_service_bill;
CREATE UNIQUE INDEX one_live_service_bill ON campus.fee_bills(school_id,service,lower(label),enrolment_id)
 WHERE cancel_entry IS NULL AND service IN ('Transport','Hostel');

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sale_products','fee_plan_goods','fee_bill_goods'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY finance_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.finance_reader()))',t);
  EXECUTE format('CREATE POLICY finance_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))',t);
 END LOOP;
END $$;
CREATE POLICY finance_update ON campus.sale_products FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.finance_writer()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.finance_writer()));
GRANT SELECT ON campus.sale_products,campus.fee_plan_goods,campus.fee_bill_goods TO campus_api;
GRANT INSERT(school_id,id,name,kind,active,payload_hash),UPDATE(name,kind,active,version,payload_hash)
 ON campus.sale_products TO campus_api;
GRANT INSERT ON campus.fee_plan_goods,campus.fee_bill_goods TO campus_api;
GRANT INSERT(product_id,size,price),UPDATE(size,price) ON campus.stock_items TO campus_api;
GRANT INSERT(goods_id) ON campus.stock_movements TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.sale_products
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();
-- Records price changes, which stock items did not have before.
CREATE TRIGGER audit_change AFTER UPDATE OF price ON campus.stock_items
 FOR EACH ROW WHEN (OLD.price IS DISTINCT FROM NEW.price) EXECUTE FUNCTION campus.audit_change();
