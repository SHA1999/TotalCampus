CREATE TABLE campus.students (
  school_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  origin_enrolment_id uuid NOT NULL,
  name text NOT NULL,
  birth_date date,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,origin_enrolment_id),
  FOREIGN KEY(school_id,origin_enrolment_id) REFERENCES campus.enrolments
);

CREATE TABLE campus.guardians (
  school_id text REFERENCES campus.schools,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL,
  phone text NOT NULL DEFAULT '',
  email text NOT NULL DEFAULT '',
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  PRIMARY KEY(school_id,id)
);

CREATE TABLE campus.student_guardians (
  school_id text NOT NULL,
  student_id uuid NOT NULL,
  guardian_id uuid NOT NULL,
  relationship text NOT NULL CHECK(btrim(relationship)<>''),
  status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Verified','Revoked')),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  PRIMARY KEY(school_id,student_id,guardian_id),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians
);
CREATE INDEX student_guardians_guardian ON campus.student_guardians(school_id,guardian_id,student_id);

CREATE TABLE campus.student_record_events (
  school_id text NOT NULL,
  student_id uuid NOT NULL,
  guardian_id uuid,
  actor text NOT NULL,
  action text NOT NULL,
  version integer NOT NULL CHECK(version>0),
  created timestamptz NOT NULL DEFAULT now(),
  request_id uuid NOT NULL,
  payload_hash text NOT NULL,
  PRIMARY KEY(school_id,request_id),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,student_id,guardian_id) REFERENCES campus.student_guardians,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX student_record_history ON campus.student_record_events(school_id,student_id,created DESC,request_id);

CREATE FUNCTION campus.student_records_manager() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
   AND user_id=campus.user_ctx() AND active
   AND coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin'])
$$;
REVOKE ALL ON FUNCTION campus.student_records_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.student_records_manager() TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['students','guardians','student_guardians','student_record_events'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['guardians','student_guardians','student_record_events'] LOOP
  EXECUTE format('CREATE POLICY records_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['guardians','student_guardians'] LOOP
  EXECUTE format('CREATE POLICY records_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['students','guardians','student_guardians'] LOOP
  EXECUTE format('CREATE POLICY records_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()))',t);
 END LOOP;
END $$;

CREATE POLICY records_roster ON campus.students FOR SELECT TO campus_api USING (
  school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships WHERE
    coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin','Education User',
      'Accounts User','Accounts Manager','Moderator','Course Creator','Batch Evaluator']));
CREATE POLICY records_audit ON campus.student_record_events FOR INSERT TO campus_api WITH CHECK (
  school_id=campus.school_ctx() AND actor=campus.user_ctx() AND (SELECT campus.student_records_manager()));

-- Rosters can read the canonical name. Only record managers can read private birth dates.
GRANT SELECT(school_id,id,origin_enrolment_id,name,version) ON campus.students TO campus_api;
GRANT UPDATE(name,birth_date,version) ON campus.students TO campus_api;
CREATE FUNCTION campus.student_record_birth_date(student uuid) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT birth_date FROM campus.students WHERE school_id=campus.school_ctx() AND id=student
   AND (SELECT campus.student_records_manager())
$$;
REVOKE ALL ON FUNCTION campus.student_record_birth_date(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.student_record_birth_date(uuid) TO campus_api;

GRANT SELECT ON campus.guardians,campus.student_guardians,campus.student_record_events TO campus_api;
GRANT INSERT(school_id,id,name,phone,email,version) ON campus.guardians TO campus_api;
GRANT UPDATE(name,phone,email,version) ON campus.guardians TO campus_api;
GRANT INSERT(school_id,student_id,guardian_id,relationship,status,version) ON campus.student_guardians TO campus_api;
GRANT UPDATE(relationship,status,version) ON campus.student_guardians TO campus_api;
GRANT INSERT(school_id,student_id,guardian_id,actor,action,version,request_id,payload_hash) ON campus.student_record_events TO campus_api;

-- Backfill and admission share the same import. Each enrolment receives its own student and
-- guardian IDs, even if another household record uses the same contact details.
CREATE FUNCTION campus.initialize_student_records(target_school text,target_enrolment uuid) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 WITH admissions AS MATERIALIZED (
   SELECT x.school_id,x.id AS origin_enrolment_id,gen_random_uuid() AS student_id,
     gen_random_uuid() AS guardian_id,e.student,e.guardian,e.phone,coalesce(c.email,'') AS email,
     CASE WHEN e.profile->>'birthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       AND pg_input_is_valid(e.profile->>'birthDate','date') THEN
         CASE WHEN (e.profile->>'birthDate')::date<=current_date THEN (e.profile->>'birthDate')::date END
     END AS birth_date,
     coalesce(nullif(btrim(e.profile->>'relationship'),''),'Guardian') AS relationship
   FROM campus.enrolments x JOIN campus.enquiries e ON (e.school_id,e.id)=(x.school_id,x.enquiry_id)
   LEFT JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
   WHERE (target_school IS NULL OR x.school_id=target_school)
     AND (target_enrolment IS NULL OR x.id=target_enrolment)
     AND NOT EXISTS(SELECT FROM campus.students s WHERE (s.school_id,s.origin_enrolment_id)=(x.school_id,x.id))
 ), pupils AS (
   INSERT INTO campus.students(school_id,id,origin_enrolment_id,name,birth_date)
   SELECT school_id,student_id,origin_enrolment_id,student,birth_date FROM admissions RETURNING school_id,id
 ), parents AS (
   INSERT INTO campus.guardians(school_id,id,name,phone,email)
   SELECT school_id,guardian_id,guardian,phone,email FROM admissions RETURNING school_id,id
 )
 INSERT INTO campus.student_guardians(school_id,student_id,guardian_id,relationship)
 SELECT a.school_id,a.student_id,a.guardian_id,a.relationship FROM admissions a
 JOIN pupils p ON (p.school_id,p.id)=(a.school_id,a.student_id)
 JOIN parents g ON (g.school_id,g.id)=(a.school_id,a.guardian_id)
$$;
REVOKE ALL ON FUNCTION campus.initialize_student_records(text,uuid) FROM PUBLIC;

CREATE FUNCTION campus.create_admission_student_record() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.initialize_student_records(NEW.school_id,NEW.id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.create_admission_student_record() FROM PUBLIC;
CREATE TRIGGER create_admission_student_record AFTER INSERT ON campus.enrolments
 FOR EACH ROW EXECUTE FUNCTION campus.create_admission_student_record();

-- Installing the trigger locks concurrent admission writes until the migration commits.
SELECT campus.initialize_student_records(NULL,NULL);
