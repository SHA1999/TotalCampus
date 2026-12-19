-- Exams, marks and published report cards.
CREATE TABLE campus.grade_scales (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE campus.grade_bands (
  school_id text NOT NULL REFERENCES campus.grade_scales,
  minimum smallint NOT NULL CHECK(minimum BETWEEN 0 AND 100),
  grade text NOT NULL CHECK(grade ~ '^[A-Z][A-Z0-9+-]{0,3}$'),
  PRIMARY KEY(school_id,minimum), UNIQUE(school_id,grade)
);
CREATE TABLE campus.exams (
  school_id text NOT NULL, id uuid NOT NULL,
  year integer NOT NULL, grade integer NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 60),
  published boolean NOT NULL DEFAULT false,
  -- How many times report cards have been issued.
  issue integer NOT NULL DEFAULT 0 CHECK(issue>=0),
  version integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,year) REFERENCES campus.academic_periods,
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(NOT published OR issue>0)
);
CREATE UNIQUE INDEX exam_names ON campus.exams(school_id,year,grade,lower(name));
CREATE TABLE campus.exam_papers (
  school_id text NOT NULL, id uuid NOT NULL, exam_id uuid NOT NULL, subject_id uuid NOT NULL,
  held date NOT NULL, starts time NOT NULL, ends time NOT NULL,
  maximum smallint NOT NULL CHECK(maximum BETWEEN 1 AND 1000),
  pass smallint NOT NULL,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,exam_id,subject_id),
  FOREIGN KEY(school_id,exam_id) REFERENCES campus.exams,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  CHECK(starts<ends), CHECK(pass BETWEEN 0 AND maximum)
);
-- One version for each paper and section, so two teachers cannot overwrite each other.
CREATE TABLE campus.mark_sheets (
  school_id text NOT NULL, paper_id uuid NOT NULL, section_id uuid NOT NULL,
  version integer NOT NULL CHECK(version>0),
  actor text NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,paper_id,section_id),
  FOREIGN KEY(school_id,paper_id) REFERENCES campus.exam_papers,
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
-- Marks follow the student between sections. Neither marks nor absent means not entered yet.
CREATE TABLE campus.exam_marks (
  school_id text NOT NULL, paper_id uuid NOT NULL, enrolment_id uuid NOT NULL,
  marks numeric(6,2) CHECK(marks>=0),
  absent boolean NOT NULL DEFAULT false,
  PRIMARY KEY(school_id,paper_id,enrolment_id),
  FOREIGN KEY(school_id,paper_id) REFERENCES campus.exam_papers,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments,
  CHECK(NOT(absent AND marks IS NOT NULL))
);
CREATE TABLE campus.mark_revisions (
  school_id text NOT NULL, paper_id uuid NOT NULL, section_id uuid NOT NULL, version integer NOT NULL,
  actor text NOT NULL, marks jsonb NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,paper_id,section_id,version),
  FOREIGN KEY(school_id,paper_id,section_id) REFERENCES campus.mark_sheets,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
-- A published card is a copy. Later changes to marks, names or grades cannot alter it.
CREATE TABLE campus.report_cards (
  school_id text NOT NULL, exam_id uuid NOT NULL, issue integer NOT NULL CHECK(issue>0),
  enrolment_id uuid NOT NULL, section_id uuid NOT NULL,
  card jsonb NOT NULL, actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,exam_id,issue,enrolment_id),
  FOREIGN KEY(school_id,exam_id) REFERENCES campus.exams,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments,
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

-- Administrators, the class teacher and the subject's timetable teacher can enter a section's marks.
CREATE FUNCTION campus.marks_paper(paper uuid, section uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.runs_section(section) OR (campus.academic_reader() AND EXISTS(
  SELECT FROM campus.exam_papers p JOIN campus.timetable_lessons l ON (l.school_id,l.subject_id)=(p.school_id,p.subject_id)
  WHERE p.school_id=campus.school_ctx() AND p.id=paper AND l.section_id=section AND l.teacher=campus.user_ctx()))
$$;
CREATE FUNCTION campus.marks_student(paper uuid, enrolment uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.academic_manager() OR EXISTS(SELECT FROM campus.placements p
  WHERE p.school_id=campus.school_ctx() AND p.enrolment_id=enrolment AND campus.marks_paper(paper,p.section_id))
$$;
CREATE FUNCTION campus.open_paper(paper uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.exam_papers p JOIN campus.exams e ON (e.school_id,e.id)=(p.school_id,p.exam_id)
  WHERE p.school_id=campus.school_ctx() AND p.id=paper AND NOT e.published)
$$;
REVOKE ALL ON FUNCTION campus.marks_paper(uuid,uuid),campus.marks_student(uuid,uuid),campus.open_paper(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.marks_paper(uuid,uuid),campus.marks_student(uuid,uuid),campus.open_paper(uuid) TO campus_api;

-- The nine-point style bands used by many CBSE schools. Administrators can change them.
CREATE FUNCTION campus.default_grades() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.grade_scales(school_id) VALUES(NEW.id);
 INSERT INTO campus.grade_bands(school_id,minimum,grade) SELECT NEW.id,m,g FROM (VALUES
  (91,'A1'),(81,'A2'),(71,'B1'),(61,'B2'),(51,'C1'),(41,'C2'),(33,'D'),(0,'E')) x(m,g);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.default_grades() FROM PUBLIC;
CREATE TRIGGER default_grades AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.default_grades();
INSERT INTO campus.grade_scales(school_id) SELECT id FROM campus.schools;
INSERT INTO campus.grade_bands(school_id,minimum,grade) SELECT c.id,m,g FROM campus.schools c CROSS JOIN (VALUES
  (91,'A1'),(81,'A2'),(71,'B1'),(61,'B2'),(51,'C1'),(41,'C2'),(33,'D'),(0,'E')) x(m,g);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['grade_scales','grade_bands','exams','exam_papers','mark_sheets','exam_marks','mark_revisions','report_cards'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['grade_scales','grade_bands','exams','exam_papers'] LOOP
  EXECUTE format('CREATE POLICY exam_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_reader()))',t);
  EXECUTE format('CREATE POLICY exam_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
  EXECUTE format('CREATE POLICY exam_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
  EXECUTE format('CREATE POLICY exam_delete ON campus.%I FOR DELETE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['mark_sheets','mark_revisions'] LOOP
  EXECUTE format('CREATE POLICY sheet_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND campus.marks_paper(paper_id,section_id))',t);
  EXECUTE format('CREATE POLICY sheet_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND campus.marks_paper(paper_id,section_id)
    AND campus.open_paper(paper_id) AND actor=campus.user_ctx())',t);
 END LOOP;
END $$;
CREATE POLICY open_papers ON campus.exam_papers AS RESTRICTIVE FOR UPDATE TO campus_api
 USING (campus.open_paper(id)) WITH CHECK (true);
CREATE POLICY sheet_update ON campus.mark_sheets FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_paper(paper_id,section_id) AND campus.open_paper(paper_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.marks_paper(paper_id,section_id) AND actor=campus.user_ctx());
CREATE POLICY marks_read ON campus.exam_marks FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_student(paper_id,enrolment_id));
CREATE POLICY marks_insert ON campus.exam_marks FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.marks_student(paper_id,enrolment_id) AND campus.open_paper(paper_id));
CREATE POLICY marks_update ON campus.exam_marks FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_student(paper_id,enrolment_id) AND campus.open_paper(paper_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.marks_student(paper_id,enrolment_id));
CREATE POLICY cards_read ON campus.report_cards FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.runs_section(section_id));
CREATE POLICY cards_insert ON campus.report_cards FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()) AND actor=campus.user_ctx());

GRANT SELECT ON campus.grade_scales,campus.grade_bands,campus.exams,campus.exam_papers,campus.mark_sheets,campus.exam_marks,
 campus.mark_revisions,campus.report_cards TO campus_api;
GRANT UPDATE(version) ON campus.grade_scales TO campus_api;
GRANT INSERT,DELETE ON campus.grade_bands TO campus_api;
GRANT INSERT(school_id,id,year,grade,name,actor),UPDATE(published,issue,version),DELETE ON campus.exams TO campus_api;
GRANT INSERT(school_id,id,exam_id,subject_id,held,starts,ends,maximum,pass),
 UPDATE(subject_id,held,starts,ends,maximum,pass,version),DELETE ON campus.exam_papers TO campus_api;
GRANT INSERT(school_id,paper_id,section_id,version,actor),UPDATE(version,actor,updated) ON campus.mark_sheets TO campus_api;
GRANT INSERT,UPDATE(marks,absent) ON campus.exam_marks TO campus_api;
GRANT INSERT(school_id,paper_id,section_id,version,actor,marks) ON campus.mark_revisions TO campus_api;
GRANT INSERT(school_id,exam_id,issue,enrolment_id,section_id,card,actor) ON campus.report_cards TO campus_api;
