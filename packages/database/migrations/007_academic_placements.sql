CREATE TABLE campus.sections (
  school_id text NOT NULL,
  id uuid NOT NULL,
  year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  grade integer NOT NULL CHECK(grade BETWEEN 1 AND 12),
  name text NOT NULL CHECK(name ~ '^[A-Z0-9]{1,12}$'),
  capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 999),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,year,grade,name),
  UNIQUE(school_id,id,grade),
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses
);

-- The common grade in both foreign keys keeps a placement in its enrolled class.
ALTER TABLE campus.enrolments ADD UNIQUE(school_id,id,grade);
CREATE TABLE campus.placements (
  school_id text NOT NULL,
  enrolment_id uuid NOT NULL,
  section_id uuid NOT NULL,
  grade integer NOT NULL,
  roll integer NOT NULL CHECK(roll BETWEEN 1 AND 999),
  version integer NOT NULL CHECK(version>0),
  PRIMARY KEY(school_id,enrolment_id),
  UNIQUE(school_id,section_id,roll),
  FOREIGN KEY(school_id,enrolment_id,grade) REFERENCES campus.enrolments(school_id,id,grade),
  FOREIGN KEY(school_id,section_id,grade) REFERENCES campus.sections(school_id,id,grade)
);

-- Keep school academic changes in an append-only history, independent of CRM activity.
CREATE TABLE campus.academic_events (
  school_id text NOT NULL,
  id uuid DEFAULT gen_random_uuid(),
  section_id uuid NOT NULL,
  enrolment_id uuid,
  actor text NOT NULL,
  action text NOT NULL,
  roll integer,
  version integer,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,enrolment_id,version),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.enrolments,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK ((action='Section created' AND enrolment_id IS NULL AND roll IS NULL AND version IS NULL)
    OR (action IN ('Placement assigned','Placement changed') AND enrolment_id IS NOT NULL
      AND roll IS NOT NULL AND roll BETWEEN 1 AND 999 AND version IS NOT NULL AND version>0))
);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sections','placements','academic_events'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY academic_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships
     WHERE coalesce(profiles,ARRAY[access_role]) && ARRAY[''Admin'',''ERP Admin'',''Education User'']))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['sections','placements'] LOOP
  EXECUTE format('CREATE POLICY academic_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships
     WHERE coalesce(profiles,ARRAY[access_role]) && ARRAY[''Admin'',''ERP Admin'']))',t);
 END LOOP;
END $$;
CREATE POLICY academic_update ON campus.placements FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships
    WHERE coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin']))
 WITH CHECK (school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships
    WHERE coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin']));
CREATE POLICY academic_audit ON campus.academic_events FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx()
   AND EXISTS(SELECT FROM campus.memberships
    WHERE coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin']));

GRANT SELECT,INSERT ON campus.sections,campus.placements TO campus_api;
GRANT UPDATE(section_id,roll,version) ON campus.placements TO campus_api;
GRANT SELECT ON campus.academic_events TO campus_api;
GRANT INSERT(school_id,section_id,enrolment_id,actor,action,roll,version) ON campus.academic_events TO campus_api;
