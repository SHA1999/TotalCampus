CREATE SCHEMA campus;
GRANT USAGE ON SCHEMA campus TO campus_api, campus_worker;
CREATE TABLE campus.schools (
  id text PRIMARY KEY,
  name text NOT NULL
);
CREATE TABLE campus.memberships (
  school_id text REFERENCES campus.schools, user_id text,
  display_name text NOT NULL, active boolean NOT NULL DEFAULT true,
  PRIMARY KEY(school_id, user_id)
);
CREATE TABLE campus.enquiries (
  school_id text REFERENCES campus.schools, id uuid,
  student text NOT NULL, guardian text NOT NULL, phone text NOT NULL,
  grade integer NOT NULL CHECK(grade BETWEEN 1 AND 12),
  source text NOT NULL, follow_up date, note text NOT NULL DEFAULT '',
  stage text NOT NULL DEFAULT 'New' CHECK(stage IN ('New','Contacted','Visit scheduled','Applied','Admitted')),
  version integer NOT NULL DEFAULT 1,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id)
);
CREATE INDEX enquiry_queue ON campus.enquiries(school_id,updated DESC);
CREATE TABLE campus.courses (
  school_id text REFERENCES campus.schools, grade integer, title text NOT NULL,
  PRIMARY KEY(school_id, grade)
);
CREATE TABLE campus.enrolments (
  school_id text, id uuid DEFAULT gen_random_uuid(), enquiry_id uuid NOT NULL,
  grade integer NOT NULL, admission_no bigint GENERATED ALWAYS AS IDENTITY,
  enrolled date NOT NULL DEFAULT CURRENT_DATE,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,enquiry_id),
  FOREIGN KEY(school_id,enquiry_id) REFERENCES campus.enquiries,
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses
);
CREATE TABLE campus.invoices (
  school_id text, enrolment_id uuid, amount integer NOT NULL CHECK(amount>0),
  PRIMARY KEY(school_id,enrolment_id),
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.enrolments
);
CREATE TABLE campus.receipts (
  school_id text, enrolment_id uuid, issued timestamptz NOT NULL DEFAULT now(),
  issued_by text NOT NULL, PRIMARY KEY (school_id,enrolment_id),
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.invoices,
  FOREIGN KEY(school_id,issued_by) REFERENCES campus.memberships
);
CREATE TABLE campus.events (
  school_id text, id uuid DEFAULT gen_random_uuid(), enquiry_id uuid NOT NULL,
  actor text NOT NULL, action text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  processed timestamptz, PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,enquiry_id) REFERENCES campus.enquiries,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX pending_events ON campus.events(school_id,created) WHERE processed IS NULL;
CREATE TABLE campus.activity (
  school_id text, event_id uuid, summary text NOT NULL,
  PRIMARY KEY(school_id,event_id),
  FOREIGN KEY(school_id,event_id) REFERENCES campus.events
);
CREATE FUNCTION campus.school_ctx() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('tc.school_id',true),'') $$;
CREATE FUNCTION campus.user_ctx() RETURNS text LANGUAGE sql STABLE AS
$$ SELECT nullif(current_setting('tc.user_id',true),'') $$;

ALTER TABLE campus.memberships ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.memberships FORCE ROW LEVEL SECURITY;
CREATE POLICY self_access ON campus.memberships FOR SELECT TO campus_api
 USING(school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active);
ALTER TABLE campus.schools ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.schools FORCE ROW LEVEL SECURITY;
CREATE POLICY current_school ON campus.schools FOR SELECT TO campus_api
 USING(id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships));
-- Only the scheduler may enumerate school identifiers.
CREATE POLICY worker_directory ON campus.schools FOR SELECT TO campus_worker USING(true);
GRANT SELECT(id) ON campus.schools TO campus_worker;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['enquiries','courses','enrolments','invoices','receipts','events','activity'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY member_scope ON campus.%I TO campus_api
    USING (school_id=campus.school_ctx() AND EXISTS (SELECT FROM campus.memberships))
    WITH CHECK (school_id=campus.school_ctx() AND EXISTS (SELECT FROM campus.memberships))',t);
 END LOOP;
END $$;
CREATE POLICY worker_events ON campus.events TO campus_worker
 USING (school_id=campus.school_ctx()) WITH CHECK (school_id=campus.school_ctx());
CREATE POLICY worker_feed ON campus.activity TO campus_worker
 USING (school_id=campus.school_ctx()) WITH CHECK (school_id=campus.school_ctx());
GRANT SELECT ON ALL TABLES IN SCHEMA campus TO campus_api;
GRANT INSERT ON campus.enquiries,campus.enrolments,campus.invoices,campus.events,campus.receipts TO campus_api;
GRANT UPDATE(student,guardian,phone,grade,source,follow_up,note,stage,version,updated) ON campus.enquiries TO campus_api;
GRANT SELECT,UPDATE(processed) ON campus.events TO campus_worker;
GRANT SELECT, INSERT ON campus.activity TO campus_worker;
