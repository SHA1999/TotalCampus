-- CampusWeave | Shared PostgreSQL isolation exercise
-- Use an EMPTY DISPOSABLE PostgreSQL database as an administrator.
-- psql -X -v ON_ERROR_STOP=1 -d disposable_db -f school-isolation.sql
-- The final ROLLBACK removes the test role, schema and all synthetic records.
-- This is a test fixture, not a production migration or a full billing schema.
-- Only a trusted API may choose the user and school from a verified request.
-- Settings alone cannot protect against a compromised API that can run arbitrary SQL.

BEGIN;
CREATE ROLE tc_demo_api NOLOGIN NOSUPERUSER NOCREATEDB NOCREATEROLE NOINHERIT NOBYPASSRLS;
CREATE SCHEMA tc_demo;
REVOKE ALL ON SCHEMA tc_demo FROM PUBLIC;
GRANT USAGE ON SCHEMA tc_demo TO tc_demo_api;
SET LOCAL search_path = pg_catalog, tc_demo;

-- Small numeric identifiers make the fixture easy to read. Use opaque IDs in public URLs.
CREATE TABLE tc_demo.school (
  id bigint PRIMARY KEY, domain text UNIQUE NOT NULL
);
CREATE TABLE tc_demo.account (
  id bigint PRIMARY KEY, subject text UNIQUE NOT NULL
);
CREATE TABLE tc_demo.membership (
  school_id bigint REFERENCES tc_demo.school(id), user_id bigint REFERENCES tc_demo.account(id),
  active boolean NOT NULL DEFAULT true, PRIMARY KEY (school_id,user_id)
);
CREATE TABLE tc_demo.role_assignment (
  school_id bigint, user_id bigint,
  role_code text CHECK (role_code IN ('registrar','finance','guardian')),
  PRIMARY KEY (school_id,user_id,role_code),
  FOREIGN KEY (school_id,user_id) REFERENCES tc_demo.membership(school_id,user_id)
);
CREATE TABLE tc_demo.student (
  school_id bigint REFERENCES tc_demo.school(id), id bigint, admission_no text NOT NULL,
  display_name text NOT NULL, PRIMARY KEY (school_id,id), UNIQUE (school_id,admission_no)
);
CREATE TABLE tc_demo.guardian_link (
  school_id bigint, user_id bigint, student_id bigint, allowed boolean NOT NULL DEFAULT true,
  PRIMARY KEY (school_id,user_id,student_id),
  FOREIGN KEY (school_id,user_id) REFERENCES tc_demo.membership(school_id,user_id),
  FOREIGN KEY (school_id,student_id) REFERENCES tc_demo.student(school_id,id)
);
CREATE TABLE tc_demo.invoice (
  school_id bigint, id bigint, student_id bigint NOT NULL,
  invoice_no text NOT NULL, amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  PRIMARY KEY (school_id,id), UNIQUE (school_id,invoice_no),
  FOREIGN KEY (school_id,student_id) REFERENCES tc_demo.student(school_id,id)
);
CREATE INDEX invoice_student_idx ON tc_demo.invoice(school_id,student_id);
CREATE TABLE tc_demo.capture (
  school_id bigint, id bigint, invoice_id bigint NOT NULL,
  merchant_ref text NOT NULL, provider_payment_id text NOT NULL,
  amount_paise bigint NOT NULL CHECK (amount_paise > 0),
  PRIMARY KEY (school_id,id), UNIQUE (school_id,merchant_ref,provider_payment_id),
  FOREIGN KEY (school_id,invoice_id) REFERENCES tc_demo.invoice(school_id,id)
);
CREATE INDEX capture_invoice_idx ON tc_demo.capture(school_id,invoice_id);

INSERT INTO tc_demo.school VALUES (1,'a.example.test'),(2,'b.example.test');
INSERT INTO tc_demo.account VALUES (11,'a-staff'),(12,'a-guardian'),(13,'former-staff'),(21,'b-registrar');
INSERT INTO tc_demo.membership VALUES (1,11,true),(1,12,true),(1,13,false),(2,21,true);
INSERT INTO tc_demo.role_assignment VALUES
 (1,11,'registrar'),(1,11,'finance'),(1,12,'guardian'),(1,13,'registrar'),(2,21,'registrar');
-- Schools can reuse admission and invoice numbers and even local IDs.
INSERT INTO tc_demo.student VALUES
 (1,1,'001','A first child'),(1,2,'002','A sibling'),(1,3,'003','A other family'),
 (2,1,'001','B first child'),(2,4,'004','B other child');
INSERT INTO tc_demo.guardian_link VALUES (1,12,1,true),(1,12,2,true),(1,12,3,false);
INSERT INTO tc_demo.invoice VALUES
 (1,1,1,'INV-1',250000),(1,2,2,'INV-2',180000),(1,3,3,'INV-3',95000),(2,1,1,'INV-1',200000);

-- No permission to read the global directory. Trusted identity and host resolution
-- happen before school-scoped operations. All functions below are SECURITY INVOKER.
GRANT SELECT ON tc_demo.membership,tc_demo.role_assignment,tc_demo.guardian_link,
  tc_demo.student,tc_demo.invoice,tc_demo.capture TO tc_demo_api;
GRANT INSERT ON tc_demo.student,tc_demo.invoice,tc_demo.capture TO tc_demo_api;

CREATE FUNCTION tc_demo.school_ctx() RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('tc.school_id',true),'')::bigint
$$;
CREATE FUNCTION tc_demo.user_ctx() RETURNS bigint LANGUAGE sql STABLE AS $$
  SELECT NULLIF(current_setting('tc.user_id',true),'')::bigint
$$;

ALTER TABLE tc_demo.membership ENABLE ROW LEVEL SECURITY;
ALTER TABLE tc_demo.membership FORCE ROW LEVEL SECURITY;
CREATE POLICY self_membership ON tc_demo.membership FOR SELECT TO tc_demo_api
  USING (school_id=tc_demo.school_ctx() AND user_id=tc_demo.user_ctx() AND active);
ALTER TABLE tc_demo.role_assignment ENABLE ROW LEVEL SECURITY;
ALTER TABLE tc_demo.role_assignment FORCE ROW LEVEL SECURITY;
CREATE POLICY self_role ON tc_demo.role_assignment FOR SELECT TO tc_demo_api
  USING (school_id=tc_demo.school_ctx() AND user_id=tc_demo.user_ctx()
         AND EXISTS (SELECT FROM tc_demo.membership));
-- Both tables above are scoped to the current school and user by RLS.
CREATE FUNCTION tc_demo.has_role(wanted text) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM tc_demo.role_assignment
                 WHERE school_id=tc_demo.school_ctx() AND user_id=tc_demo.user_ctx()
                   AND role_code=wanted)
$$;
ALTER TABLE tc_demo.guardian_link ENABLE ROW LEVEL SECURITY;
ALTER TABLE tc_demo.guardian_link FORCE ROW LEVEL SECURITY;
CREATE POLICY own_links ON tc_demo.guardian_link FOR SELECT TO tc_demo_api
  USING (school_id=tc_demo.school_ctx() AND user_id=tc_demo.user_ctx()
         AND allowed AND tc_demo.has_role('guardian'));
CREATE FUNCTION tc_demo.linked(child bigint) RETURNS boolean LANGUAGE sql STABLE AS $$
  SELECT EXISTS (SELECT FROM tc_demo.guardian_link
                 WHERE school_id=tc_demo.school_ctx() AND user_id=tc_demo.user_ctx()
                   AND student_id=child AND allowed)
$$;

ALTER TABLE tc_demo.student ENABLE ROW LEVEL SECURITY;
ALTER TABLE tc_demo.student FORCE ROW LEVEL SECURITY;
CREATE POLICY read_student ON tc_demo.student FOR SELECT TO tc_demo_api
  USING (school_id=tc_demo.school_ctx() AND
         (tc_demo.has_role('registrar') OR tc_demo.linked(id)));
CREATE POLICY create_student ON tc_demo.student FOR INSERT TO tc_demo_api
  WITH CHECK (school_id=tc_demo.school_ctx() AND tc_demo.has_role('registrar'));

ALTER TABLE tc_demo.invoice ENABLE ROW LEVEL SECURITY;
ALTER TABLE tc_demo.invoice FORCE ROW LEVEL SECURITY;
CREATE POLICY read_invoice ON tc_demo.invoice FOR SELECT TO tc_demo_api
  USING (school_id=tc_demo.school_ctx() AND
         (tc_demo.has_role('finance') OR tc_demo.linked(student_id)));
CREATE POLICY issue_invoice ON tc_demo.invoice FOR INSERT TO tc_demo_api
  WITH CHECK (school_id=tc_demo.school_ctx() AND tc_demo.has_role('finance'));

ALTER TABLE tc_demo.capture ENABLE ROW LEVEL SECURITY;
ALTER TABLE tc_demo.capture FORCE ROW LEVEL SECURITY;
CREATE POLICY read_capture ON tc_demo.capture FOR SELECT TO tc_demo_api
  USING (school_id=tc_demo.school_ctx() AND tc_demo.has_role('finance'));
CREATE POLICY create_capture ON tc_demo.capture FOR INSERT TO tc_demo_api
  WITH CHECK (school_id=tc_demo.school_ctx() AND tc_demo.has_role('finance'));
-- In production use a distinct payment processor role and a validated posting command.
-- The capture key demonstrates deduplication only. It does not verify payment signatures.

SET LOCAL ROLE tc_demo_api;
DO $test$
BEGIN
 IF current_user <> 'tc_demo_api' THEN RAISE EXCEPTION 'Incorrect runtime role'; END IF;
 IF EXISTS(SELECT FROM tc_demo.student) THEN RAISE EXCEPTION 'Context missing'; END IF;
 RAISE NOTICE 'PASS 1. No student rows without a context';
END $test$;

SAVEPOINT pooled_connection;
SELECT set_config('tc.school_id','1',true),set_config('tc.user_id','11',true);
DO $test$
BEGIN
 IF (SELECT count(*) FROM tc_demo.student)<>3 OR EXISTS(SELECT FROM tc_demo.student WHERE school_id<>1)
 THEN RAISE EXCEPTION 'Incorrect school A view'; END IF;
 RAISE NOTICE 'PASS 2. School A sees only its three students even without a WHERE clause';
 BEGIN
  INSERT INTO tc_demo.student VALUES (2,8,'008','Must fail');
  RAISE EXCEPTION 'Accepted foreign write';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS 3. Cross-school insert denied by RLS'; END;
 BEGIN
  INSERT INTO tc_demo.invoice VALUES (1,8,4,'INV-8',12300);
  RAISE EXCEPTION 'Accepted foreign reference';
 EXCEPTION WHEN foreign_key_violation THEN RAISE NOTICE 'PASS 4. Composite key rejects a child who exists only in B'; END;
 INSERT INTO tc_demo.capture VALUES (1,1,1,'merchant-a','pay-one',250000);
 INSERT INTO tc_demo.capture VALUES (1,2,1,'merchant-a','pay-one',250000)
   ON CONFLICT (school_id,merchant_ref,provider_payment_id) DO NOTHING;
 IF (SELECT count(*) FROM tc_demo.capture)<>1 THEN RAISE EXCEPTION 'Duplicate capture'; END IF;
 RAISE NOTICE 'PASS 5. Repeated payment ID recorded once';
END $test$;

SELECT set_config('tc.user_id','12',true);
DO $test$
BEGIN
 IF (SELECT count(*) FROM tc_demo.student)<>2 OR EXISTS(SELECT FROM tc_demo.student WHERE id=3 OR school_id<>1)
 THEN RAISE EXCEPTION 'Incorrect family'; END IF;
 RAISE NOTICE 'PASS 6. Guardian sees siblings, revoked link excluded';
 IF (SELECT count(*) FROM tc_demo.invoice)<>2 OR EXISTS(SELECT FROM tc_demo.invoice WHERE student_id=3 OR school_id<>1)
    OR EXISTS(SELECT FROM tc_demo.capture) THEN RAISE EXCEPTION 'Incorrect guardian invoices'; END IF;
 RAISE NOTICE 'PASS 7. Guardian sees only linked invoices and no raw captures';
 BEGIN
  INSERT INTO tc_demo.invoice VALUES (1,7,1,'INV-7',100);
  RAISE EXCEPTION 'Guardian invoice write allowed';
 EXCEPTION WHEN insufficient_privilege THEN RAISE NOTICE 'PASS 8. Guardian invoice write denied'; END;
END $test$;
SELECT set_config('tc.user_id','13',true);
DO $test$
BEGIN
 IF EXISTS (SELECT FROM tc_demo.student) THEN RAISE EXCEPTION 'Inactive account visible'; END IF;
 RAISE NOTICE 'PASS 9. Inactive member cannot read students';
END $test$;
SELECT set_config('tc.user_id','11',true),set_config('tc.school_id','2',true);
DO $test$
BEGIN
 IF EXISTS (SELECT FROM tc_demo.student) THEN RAISE EXCEPTION 'Membership not enforced'; END IF;
 RAISE NOTICE 'PASS 10. Changing school without membership exposes no rows';
END $test$;
SELECT set_config('tc.user_id','21',true);
DO $test$
BEGIN
 IF (SELECT count(*) FROM tc_demo.student)<>2 OR EXISTS(SELECT FROM tc_demo.student WHERE school_id<>2)
 THEN RAISE EXCEPTION 'Incorrect school B view'; END IF;
 IF EXISTS (SELECT FROM tc_demo.invoice) THEN RAISE EXCEPTION 'Registrar saw invoices'; END IF;
 RAISE NOTICE 'PASS 11. School B registrar sees the B roster and no finance records';
END $test$;
ROLLBACK TO SAVEPOINT pooled_connection;
DO $test$
BEGIN
 IF tc_demo.school_ctx() IS NOT NULL OR tc_demo.user_ctx() IS NOT NULL OR EXISTS(SELECT FROM tc_demo.student)
 THEN RAISE EXCEPTION 'Stale transaction context'; END IF;
 RAISE NOTICE 'PASS 12. Rolling back the scope clears transaction-local identity';
END $test$;
ROLLBACK;
