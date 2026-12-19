CREATE TABLE campus.academic_periods (
  school_id text REFERENCES campus.schools,
  year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  PRIMARY KEY(school_id,year)
);

CREATE FUNCTION campus.create_section_academic_period() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.academic_periods(school_id,year) VALUES(NEW.school_id,NEW.year)
 ON CONFLICT DO NOTHING;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.create_section_academic_period() FROM PUBLIC;
CREATE TRIGGER create_section_academic_period AFTER INSERT ON campus.sections
 FOR EACH ROW EXECUTE FUNCTION campus.create_section_academic_period();

INSERT INTO campus.academic_periods(school_id,year) SELECT DISTINCT school_id,year FROM campus.sections;
-- The successful section insert creates its period within the same transaction.
ALTER TABLE campus.sections ADD FOREIGN KEY(school_id,year) REFERENCES campus.academic_periods
 DEFERRABLE INITIALLY DEFERRED;

CREATE TABLE campus.annual_enrolments (
  school_id text NOT NULL,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  year integer,
  grade integer NOT NULL CHECK(grade BETWEEN 1 AND 12),
  active boolean NOT NULL DEFAULT true,
  kind text NOT NULL CHECK(kind IN ('Admission','Promotion','Repeat')),
  request_id uuid,
  payload_hash text,
  previous_id uuid,
  actor text,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,id,grade),
  UNIQUE(school_id,student_id,id),
  UNIQUE(school_id,student_id,year),
  UNIQUE(school_id,request_id),
  UNIQUE(school_id,previous_id),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,year) REFERENCES campus.academic_periods,
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,student_id,previous_id) REFERENCES campus.annual_enrolments(school_id,student_id,id),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(active OR year IS NOT NULL),
  CHECK((kind='Admission' AND request_id IS NULL AND payload_hash IS NULL AND previous_id IS NULL AND actor IS NULL)
    OR (kind IN ('Promotion','Repeat') AND request_id IS NOT NULL AND payload_hash IS NOT NULL
      AND previous_id IS NOT NULL AND previous_id<>id AND actor IS NOT NULL AND year IS NOT NULL))
);
CREATE UNIQUE INDEX active_annual_enrolment ON campus.annual_enrolments(school_id,student_id) WHERE active;

-- New permanent students receive an initial annual enrolment with their unchanged admission ID.
CREATE FUNCTION campus.create_admission_annual_enrolment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.annual_enrolments(school_id,id,student_id,grade,kind)
 SELECT NEW.school_id,NEW.origin_enrolment_id,NEW.id,e.grade,'Admission'
 FROM campus.enrolments e WHERE (e.school_id,e.id)=(NEW.school_id,NEW.origin_enrolment_id);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.create_admission_annual_enrolment() FROM PUBLIC;
CREATE TRIGGER create_admission_annual_enrolment AFTER INSERT ON campus.students
 FOR EACH ROW EXECUTE FUNCTION campus.create_admission_annual_enrolment();

-- Hold placement writes through the backfill so the first annual year matches the saved section.
LOCK TABLE campus.placements IN SHARE ROW EXCLUSIVE MODE;
INSERT INTO campus.annual_enrolments(school_id,id,student_id,year,grade,kind,created)
SELECT s.school_id,e.id,s.id,c.year,e.grade,'Admission',e.enrolled::timestamptz
FROM campus.students s JOIN campus.enrolments e ON (e.school_id,e.id)=(s.school_id,s.origin_enrolment_id)
LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(e.school_id,e.id)
LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id);

-- Initial annual IDs preserve existing placements, completed lessons and audit references.
ALTER TABLE campus.placements DROP CONSTRAINT placements_school_id_enrolment_id_grade_fkey;
ALTER TABLE campus.placements ADD FOREIGN KEY(school_id,enrolment_id,grade)
 REFERENCES campus.annual_enrolments(school_id,id,grade);
ALTER TABLE campus.academic_events DROP CONSTRAINT academic_events_school_id_enrolment_id_fkey;
ALTER TABLE campus.academic_events ADD FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments;
ALTER TABLE campus.lesson_completions DROP CONSTRAINT lesson_completions_school_id_enrolment_id_fkey;
ALTER TABLE campus.lesson_completions ADD FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments;

-- An active admission can receive its first year only once. Advancing closes the annual row.
CREATE FUNCTION campus.freeze_annual_enrolment() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT OLD.active OR (OLD.year IS NOT NULL AND NEW.year IS DISTINCT FROM OLD.year) THEN
  RAISE EXCEPTION 'This annual enrolment is already fixed' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.freeze_annual_enrolment() FROM PUBLIC;
CREATE TRIGGER freeze_annual_enrolment BEFORE UPDATE ON campus.annual_enrolments
 FOR EACH ROW EXECUTE FUNCTION campus.freeze_annual_enrolment();

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['academic_periods','annual_enrolments'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY annual_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships WHERE
      coalesce(profiles,ARRAY[access_role]) && ARRAY[''Admin'',''ERP Admin'',''Education User'',
        ''Accounts User'',''Accounts Manager'',''Moderator'',''Course Creator'',''Batch Evaluator'']))',t);
 END LOOP;
END $$;
CREATE POLICY annual_progress ON campus.annual_enrolments FOR INSERT TO campus_api WITH CHECK (
  school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()) AND active
    AND kind IN ('Promotion','Repeat') AND actor=campus.user_ctx());
CREATE POLICY annual_change ON campus.annual_enrolments FOR UPDATE TO campus_api USING (
  school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()) AND active)
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));

GRANT SELECT ON campus.academic_periods,campus.annual_enrolments TO campus_api;
GRANT INSERT(school_id,id,student_id,year,grade,active,kind,request_id,payload_hash,previous_id,actor) ON campus.annual_enrolments TO campus_api;
GRANT UPDATE(active,year) ON campus.annual_enrolments TO campus_api;

-- Preserve the historical section and roll. New placements and transfers must belong to the active year.
CREATE POLICY annual_placement_insert ON campus.placements AS RESTRICTIVE FOR INSERT TO campus_api WITH CHECK (
  EXISTS(SELECT FROM campus.annual_enrolments a JOIN campus.sections s ON (s.school_id,s.year)=(a.school_id,a.year)
    WHERE (a.school_id,a.id)=(placements.school_id,placements.enrolment_id)
      AND s.id=placements.section_id AND a.active));
CREATE POLICY annual_placement_update ON campus.placements AS RESTRICTIVE FOR UPDATE TO campus_api USING (
  EXISTS(SELECT FROM campus.annual_enrolments a WHERE (a.school_id,a.id)=(placements.school_id,placements.enrolment_id)
    AND a.active))
 WITH CHECK (EXISTS(SELECT FROM campus.annual_enrolments a JOIN campus.sections s ON (s.school_id,s.year)=(a.school_id,a.year)
    WHERE (a.school_id,a.id)=(placements.school_id,placements.enrolment_id)
      AND s.id=placements.section_id AND a.active));

CREATE POLICY annual_academic_event_insert ON campus.academic_events AS RESTRICTIVE FOR INSERT TO campus_api WITH CHECK (
  enrolment_id IS NULL OR EXISTS(SELECT FROM campus.annual_enrolments a JOIN campus.sections s ON (s.school_id,s.year)=(a.school_id,a.year)
    WHERE (a.school_id,a.id)=(academic_events.school_id,academic_events.enrolment_id)
      AND s.id=academic_events.section_id AND a.active));
CREATE POLICY annual_lesson_insert ON campus.lesson_completions AS RESTRICTIVE FOR INSERT TO campus_api WITH CHECK (
  EXISTS(SELECT FROM campus.annual_enrolments a WHERE (a.school_id,a.id)=(lesson_completions.school_id,lesson_completions.enrolment_id)
    AND a.active));
