-- Bus routes, hostel rooms, the students who use them, and school notices.
CREATE FUNCTION campus.service_reader() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','ERP Admin','Education User','Accounts Manager','Accounts User']) $$;
-- Everyone who works at the school. Family roles are added later and are not in this list.
CREATE FUNCTION campus.school_staff() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor',
 'ERP Admin','Education User','Accounts Manager','Accounts User','Moderator','Course Creator','Batch Evaluator',
 'HR Manager','HR User','Leave Approver','Employee']) $$;
CREATE FUNCTION campus.school_day() RETURNS date LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT (now() AT TIME ZONE 'Asia/Kolkata')::date $$;
REVOKE ALL ON FUNCTION campus.service_reader(),campus.school_staff(),campus.school_day() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.service_reader(),campus.school_staff(),campus.school_day() TO campus_api;

-- A bus route or a hostel room.
CREATE TABLE campus.service_groups (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Transport','Hostel')),
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
  -- The vehicle number of a route, or the building of a room.
  place text NOT NULL DEFAULT '' CHECK(length(place)<=80),
  -- The driver of a route, or the warden of a room.
  contact text NOT NULL DEFAULT '' CHECK(length(contact)<=80),
  phone text NOT NULL DEFAULT '' CHECK(length(phone)<=20),
  capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 500),
  -- Paise for each bill. Zero means no charge.
  fee integer NOT NULL DEFAULT 0 CHECK(fee BETWEEN 0 AND 100000000),
  -- A route's stops in order, each with a name, pickup time and drop time.
  stops jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(stops)='array'),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,id,kind)
);
CREATE UNIQUE INDEX service_names ON campus.service_groups(school_id,kind,lower(place),lower(name)) WHERE kind='Hostel';
CREATE UNIQUE INDEX route_names ON campus.service_groups(school_id,lower(name)) WHERE kind='Transport';
CREATE TABLE campus.service_members (
  school_id text NOT NULL, id uuid NOT NULL, group_id uuid NOT NULL, kind text NOT NULL, student_id uuid NOT NULL,
  stop text NOT NULL DEFAULT '' CHECK(length(stop)<=80),
  starts date NOT NULL, ends date, actor text NOT NULL,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,group_id,kind) REFERENCES campus.service_groups(school_id,id,kind),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(ends>=starts)
);
-- A student has one bus seat and one bed at a time.
CREATE UNIQUE INDEX one_service_place ON campus.service_members(school_id,student_id,kind) WHERE ends IS NULL;
CREATE INDEX service_places ON campus.service_members(school_id,group_id);

CREATE TABLE campus.notices (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  title text NOT NULL CHECK(length(title) BETWEEN 3 AND 120),
  body text NOT NULL CHECK(length(body) BETWEEN 3 AND 2000),
  audience text NOT NULL CHECK(audience IN ('Everyone','Staff','Families')),
  -- Limits a notice for families to one class.
  grade integer CHECK(grade BETWEEN 1 AND 12),
  starts date NOT NULL, ends date,
  active boolean NOT NULL DEFAULT true,
  actor text NOT NULL, version integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(ends>=starts), CHECK(grade IS NULL OR audience='Families')
);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['service_groups','service_members','notices'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY manager_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
  EXECUTE format('CREATE POLICY manager_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['service_groups','service_members'] LOOP
  EXECUTE format('CREATE POLICY service_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.service_reader()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['service_members','notices'] LOOP
  EXECUTE format('CREATE POLICY own_work ON campus.%I AS RESTRICTIVE FOR INSERT TO campus_api
    WITH CHECK (actor=campus.user_ctx())',t);
 END LOOP;
END $$;
-- A place that has ended stays as history.
CREATE POLICY live_place ON campus.service_members AS RESTRICTIVE FOR UPDATE TO campus_api USING (ends IS NULL) WITH CHECK (true);
CREATE POLICY notice_manage ON campus.notices FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()));
CREATE POLICY notice_read ON campus.notices FOR SELECT TO campus_api USING (school_id=campus.school_ctx() AND active
 AND audience IN ('Everyone','Staff') AND (SELECT campus.school_day()) BETWEEN starts AND coalesce(ends,'infinity')
 AND (SELECT campus.school_staff()));

GRANT SELECT ON campus.service_groups,campus.service_members,campus.notices TO campus_api;
GRANT INSERT(school_id,id,kind,name,place,contact,phone,capacity,fee,stops,active),
 UPDATE(name,place,contact,phone,capacity,fee,stops,active,version) ON campus.service_groups TO campus_api;
GRANT INSERT(school_id,id,group_id,kind,student_id,stop,starts,actor),UPDATE(ends,version) ON campus.service_members TO campus_api;
GRANT INSERT(school_id,id,title,body,audience,grade,starts,ends,active,actor),
 UPDATE(title,body,audience,grade,starts,ends,active,version) ON campus.notices TO campus_api;

-- Bus and hostel charges are ordinary fee bills that come from a service instead of a fee plan.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.fee_bills'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%admission_id%';
 EXECUTE format('ALTER TABLE campus.fee_bills DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.fee_schedules ALTER COLUMN plan_id DROP NOT NULL,
 ADD COLUMN service text CHECK(service IN ('Transport','Hostel')),
 ADD CONSTRAINT schedule_source CHECK((plan_id IS NULL)<>(service IS NULL));
ALTER TABLE campus.fee_bills ADD COLUMN service text CHECK(service IN ('Transport','Hostel')),
 ADD CONSTRAINT bill_source CHECK(num_nonnulls(admission_id,plan_id,service)=1
  AND (admission_id IS NULL)=(schedule_id IS NOT NULL) AND (admission_id IS NULL OR cancel_entry IS NULL));
CREATE UNIQUE INDEX one_live_service_bill ON campus.fee_bills(school_id,service,lower(label),enrolment_id)
 WHERE cancel_entry IS NULL AND service IS NOT NULL;
GRANT INSERT(service) ON campus.fee_schedules,campus.fee_bills TO campus_api;
