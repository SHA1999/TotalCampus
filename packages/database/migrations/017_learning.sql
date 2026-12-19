-- Lessons, lectures, classwork and progress. A class is one subject for one section, read from the timetable.
CREATE FUNCTION campus.learning_staff() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','ERP Admin','Education User','Moderator','Course Creator','Batch Evaluator']) $$;
CREATE FUNCTION campus.learning_manager() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','ERP Admin','Moderator']) $$;
REVOKE ALL ON FUNCTION campus.learning_staff(),campus.learning_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.learning_staff(),campus.learning_manager() TO campus_api;

-- Learning roles had no access to the timetable before, because classes did not exist here.
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['sections','placements','subjects','rooms','school_weeks','periods','holidays','timetable_lessons'] LOOP
  EXECUTE format('CREATE POLICY learning_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.learning_staff()))',t);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION campus.teachers() RETURNS TABLE(login text, name text, eligible boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name,
  m.active AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','ERP Admin','Education User']
 FROM campus.memberships m WHERE m.school_id=campus.school_ctx() AND EXISTS(
  SELECT FROM campus.memberships a WHERE a.school_id=campus.school_ctx() AND a.user_id=campus.user_ctx()
   AND a.active AND coalesce(a.profiles,ARRAY[a.access_role]) && ARRAY['Admin','ERP Admin','Education User',
    'Moderator','Course Creator','Batch Evaluator'])
$$;

-- The timetable decides what a teacher may change. Managers act for every class.
CREATE FUNCTION campus.teaches(section uuid, subject uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.learning_manager() OR (campus.has_role(ARRAY['Education User']) AND EXISTS(
  SELECT FROM campus.timetable_lessons l WHERE l.school_id=campus.school_ctx() AND l.section_id=section
   AND l.subject_id=subject AND l.teacher=campus.user_ctx()))
$$;
CREATE FUNCTION campus.marks_class(section uuid, subject uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.has_role(ARRAY['Batch Evaluator']) OR campus.teaches(section,subject)
$$;
-- Lessons are shared by every section that takes the subject in a grade, so any of its teachers may edit them.
CREATE FUNCTION campus.authors_course(y integer, g integer, subject uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.learning_manager() OR campus.has_role(ARRAY['Course Creator']) OR EXISTS(
  SELECT FROM campus.sections s WHERE s.school_id=campus.school_ctx() AND s.year=y AND s.grade=g AND campus.teaches(s.id,subject))
$$;

CREATE TABLE campus.learning_units (
  school_id text NOT NULL, id uuid NOT NULL,
  year integer NOT NULL, grade integer NOT NULL, subject_id uuid NOT NULL,
  title text NOT NULL CHECK(length(title) BETWEEN 2 AND 120),
  position integer NOT NULL,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,year) REFERENCES campus.academic_periods,
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects
);
CREATE INDEX units_by_course ON campus.learning_units(school_id,year,grade,subject_id,position);
CREATE TABLE campus.learning_lessons (
  school_id text NOT NULL, id uuid NOT NULL, unit_id uuid NOT NULL,
  title text NOT NULL CHECK(length(title) BETWEEN 2 AND 120),
  body text NOT NULL DEFAULT '' CHECK(length(body)<=20000),
  link text NOT NULL DEFAULT '' CHECK(link='' OR (link ~* '^https://' AND length(link)<=500)),
  position integer NOT NULL,
  published boolean NOT NULL DEFAULT false,
  actor text NOT NULL, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,unit_id) REFERENCES campus.learning_units,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX lessons_by_unit ON campus.learning_lessons(school_id,unit_id,position);
-- What a class covered in one timetable period. It stays true when the weekly timetable changes later.
CREATE TABLE campus.learning_lectures (
  school_id text NOT NULL, section_id uuid NOT NULL, day date NOT NULL,
  period smallint NOT NULL CHECK(period BETWEEN 1 AND 12),
  subject_id uuid NOT NULL, lesson_id uuid,
  topic text NOT NULL CHECK(length(topic) BETWEEN 2 AND 120),
  note text NOT NULL DEFAULT '' CHECK(length(note)<=2000),
  actor text NOT NULL, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,section_id,day,period),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,lesson_id) REFERENCES campus.learning_lessons,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX lectures_by_lesson ON campus.learning_lectures(school_id,lesson_id) WHERE lesson_id IS NOT NULL;
CREATE TABLE campus.learning_progress (
  school_id text NOT NULL, lesson_id uuid NOT NULL, enrolment_id uuid NOT NULL,
  finished timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,enrolment_id,lesson_id),
  FOREIGN KEY(school_id,lesson_id) REFERENCES campus.learning_lessons,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments
);
CREATE INDEX progress_by_lesson ON campus.learning_progress(school_id,lesson_id);
CREATE TABLE campus.learning_work (
  school_id text NOT NULL, id uuid NOT NULL, section_id uuid NOT NULL, subject_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Assignment','Quiz')),
  title text NOT NULL CHECK(length(title) BETWEEN 2 AND 120),
  instructions text NOT NULL DEFAULT '' CHECK(length(instructions)<=5000),
  due date NOT NULL,
  maximum integer NOT NULL CHECK(maximum BETWEEN 1 AND 5000),
  -- Each question has a prompt, options, the position of the correct option, and marks.
  questions jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(questions)='array'),
  published boolean NOT NULL DEFAULT false,
  actor text NOT NULL, version integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK((kind='Quiz')=(jsonb_array_length(questions)>0))
);
CREATE INDEX work_by_class ON campus.learning_work(school_id,section_id,subject_id,due);
CREATE TABLE campus.learning_submissions (
  school_id text NOT NULL, work_id uuid NOT NULL, enrolment_id uuid NOT NULL,
  body text NOT NULL DEFAULT '' CHECK(length(body)<=10000),
  link text NOT NULL DEFAULT '' CHECK(link='' OR (link ~* '^https://' AND length(link)<=500)),
  answers jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(answers)='array'),
  submitted timestamptz NOT NULL DEFAULT now(), late boolean NOT NULL,
  marks numeric(6,2) CHECK(marks>=0),
  feedback text NOT NULL DEFAULT '' CHECK(length(feedback)<=2000),
  -- Null while unmarked, and for a quiz marked by the system.
  marked_by text,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,work_id,enrolment_id),
  FOREIGN KEY(school_id,work_id) REFERENCES campus.learning_work,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments,
  FOREIGN KEY(school_id,marked_by) REFERENCES campus.memberships
);
CREATE INDEX submissions_by_student ON campus.learning_submissions(school_id,enrolment_id);

CREATE FUNCTION campus.authors_unit(unit uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_units u WHERE u.school_id=campus.school_ctx() AND u.id=unit
  AND campus.authors_course(u.year,u.grade,u.subject_id))
$$;
CREATE FUNCTION campus.marks_work(work uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_work w WHERE w.school_id=campus.school_ctx() AND w.id=work
  AND campus.marks_class(w.section_id,w.subject_id))
$$;
REVOKE ALL ON FUNCTION campus.teaches(uuid,uuid),campus.marks_class(uuid,uuid),campus.authors_course(integer,integer,uuid),
 campus.authors_unit(uuid),campus.marks_work(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.teaches(uuid,uuid),campus.marks_class(uuid,uuid),campus.authors_course(integer,integer,uuid),
 campus.authors_unit(uuid),campus.marks_work(uuid) TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['learning_units','learning_lessons','learning_lectures','learning_progress','learning_work','learning_submissions'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['learning_units','learning_lessons','learning_lectures','learning_progress'] LOOP
  EXECUTE format('CREATE POLICY learning_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.learning_staff()))',t);
 END LOOP;
END $$;
CREATE POLICY unit_insert ON campus.learning_units FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_course(year,grade,subject_id));
CREATE POLICY unit_update ON campus.learning_units FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_course(year,grade,subject_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_course(year,grade,subject_id));
CREATE POLICY unit_delete ON campus.learning_units FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_course(year,grade,subject_id));
CREATE POLICY lesson_insert ON campus.learning_lessons FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_unit(unit_id) AND actor=campus.user_ctx());
CREATE POLICY lesson_update ON campus.learning_lessons FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_unit(unit_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_unit(unit_id) AND actor=campus.user_ctx());
CREATE POLICY lesson_delete ON campus.learning_lessons FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_unit(unit_id));
CREATE POLICY lecture_insert ON campus.learning_lectures FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id) AND actor=campus.user_ctx());
CREATE POLICY lecture_update ON campus.learning_lectures FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id) AND actor=campus.user_ctx());
CREATE POLICY work_read ON campus.learning_work FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_class(section_id,subject_id));
CREATE POLICY work_insert ON campus.learning_work FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id) AND actor=campus.user_ctx());
CREATE POLICY work_update ON campus.learning_work FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id));
CREATE POLICY work_delete ON campus.learning_work FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id));
CREATE POLICY submission_read ON campus.learning_submissions FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_work(work_id));
CREATE POLICY submission_mark ON campus.learning_submissions FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_work(work_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.marks_work(work_id) AND marked_by=campus.user_ctx());

GRANT SELECT ON campus.learning_units,campus.learning_lessons,campus.learning_lectures,campus.learning_progress,
 campus.learning_work,campus.learning_submissions TO campus_api;
GRANT INSERT(school_id,id,year,grade,subject_id,title,position),UPDATE(title,position,version),DELETE ON campus.learning_units TO campus_api;
GRANT INSERT(school_id,id,unit_id,title,body,link,position,published,actor),
 UPDATE(title,body,link,position,published,actor,version),DELETE ON campus.learning_lessons TO campus_api;
GRANT INSERT(school_id,section_id,day,period,subject_id,lesson_id,topic,note,actor),
 UPDATE(lesson_id,topic,note,actor,version) ON campus.learning_lectures TO campus_api;
GRANT INSERT(school_id,id,section_id,subject_id,kind,title,instructions,due,maximum,questions,published,actor),
 UPDATE(title,instructions,due,maximum,questions,published,version),DELETE ON campus.learning_work TO campus_api;
GRANT UPDATE(marks,feedback,marked_by,version) ON campus.learning_submissions TO campus_api;

-- Students and parents reach learning only through these functions. Each one starts from the caller's own children.
CREATE FUNCTION campus.learner_subjects(student uuid) RETURNS TABLE(id uuid, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT u.id,u.name FROM campus.family_children() k JOIN campus.subjects u ON u.school_id=campus.school_ctx()
 WHERE k.id=student AND k."sectionId" IS NOT NULL AND (
  EXISTS(SELECT FROM campus.timetable_lessons t WHERE (t.school_id,t.section_id,t.subject_id)=(u.school_id,k."sectionId",u.id))
  OR EXISTS(SELECT FROM campus.learning_work w WHERE (w.school_id,w.section_id,w.subject_id)=(u.school_id,k."sectionId",u.id) AND w.published))
$$;
CREATE FUNCTION campus.learner_record(student uuid, monday date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH child AS MATERIALIZED (
  SELECT c.*,campus.school_ctx() AS school FROM campus.family_children() c WHERE c.id=student
 )
 SELECT jsonb_build_object(
  'days',(SELECT to_jsonb(w.days) FROM campus.school_weeks w WHERE w.school_id=k.school),
  'periods',(SELECT coalesce(jsonb_agg(jsonb_build_object('number',p.number,'starts',to_char(p.starts,'HH24:MI'),
      'ends',to_char(p.ends,'HH24:MI')) ORDER BY p.number),'[]') FROM campus.periods p WHERE p.school_id=k.school),
  'holidays',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',h.day,'name',h.name) ORDER BY h.day),'[]')
    FROM campus.holidays h WHERE h.school_id=k.school AND (h.day BETWEEN monday AND monday+6
      OR h.day BETWEEN campus.school_day() AND campus.school_day()+14)),
  'slots',(SELECT coalesce(jsonb_agg(jsonb_build_object('weekday',t.weekday,'period',t.period,'sectionId',t.section_id,
      'grade',k.grade,'section',k.section,'subjectId',u.id,'subject',u.name,'teacher',m.display_name,'room',r.name)),'[]')
    FROM campus.timetable_lessons t JOIN campus.subjects u ON (u.school_id,u.id)=(t.school_id,t.subject_id)
    LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(t.school_id,t.teacher)
    LEFT JOIN campus.rooms r ON (r.school_id,r.id)=(t.school_id,t.room_id)
    WHERE k.active AND t.school_id=k.school AND t.section_id=k."sectionId"),
  'lectures',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',l.day,'period',l.period,'sectionId',l.section_id,
      'grade',k.grade,'section',k.section,'subjectId',u.id,'subject',u.name,'topic',l.topic,'note',l.note,
      'lessonId',(SELECT s.id FROM campus.learning_lessons s WHERE (s.school_id,s.id)=(l.school_id,l.lesson_id) AND s.published),
      'version',l.version)),'[]')
    FROM campus.learning_lectures l JOIN campus.subjects u ON (u.school_id,u.id)=(l.school_id,l.subject_id)
    WHERE l.school_id=k.school AND l.section_id=k."sectionId" AND l.day BETWEEN monday AND monday+6),
  'subjects',(SELECT coalesce(jsonb_agg(jsonb_build_object('subjectId',u.id,'subject',u.name,'lessons',n.lessons,
      'finished',n.finished) ORDER BY lower(u.name)),'[]')
    FROM campus.learner_subjects(student) u CROSS JOIN LATERAL (
     SELECT count(*)::int AS lessons,count(p.lesson_id)::int AS finished FROM campus.learning_units x
     JOIN campus.learning_lessons s ON (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published
     LEFT JOIN campus.learning_progress p ON (p.school_id,p.lesson_id,p.enrolment_id)=(s.school_id,s.id,k."enrolmentId")
     WHERE (x.school_id,x.year,x.grade,x.subject_id)=(k.school,k.year,k.grade,u.id)) n),
  'work',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',w.id,'subjectId',u.id,'subject',u.name,'kind',w.kind,'title',w.title,
      'due',w.due,'maximum',w.maximum,'submitted',a.submitted,'late',coalesce(a.late,false),'marks',a.marks)
      ORDER BY w.due,w.created,w.id),'[]')
    FROM campus.learning_work w JOIN campus.subjects u ON (u.school_id,u.id)=(w.school_id,w.subject_id)
    LEFT JOIN campus.learning_submissions a ON (a.school_id,a.work_id,a.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
    WHERE w.school_id=k.school AND w.section_id=k."sectionId" AND w.published)
 ) FROM child k
$$;
-- Published lessons of one subject, or NULL when the student does not take it.
CREATE FUNCTION campus.learner_course(student uuid, subject uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons)
    ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body,'link',s.link,'finished',p.lesson_id IS NOT NULL)
      ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s
    LEFT JOIN campus.learning_progress p ON (p.school_id,p.lesson_id,p.enrolment_id)=(s.school_id,s.id,k."enrolmentId")
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published) n
   WHERE (x.school_id,x.year,x.grade,x.subject_id)=(campus.school_ctx(),k.year,k.grade,subject) AND n.lessons IS NOT NULL))
 FROM campus.family_children() k WHERE k.id=student AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=subject)
$$;
-- One piece of work. Correct answers stay out until the due date has passed and the student has answered.
CREATE FUNCTION campus.learner_work(student uuid, work uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',w.id,'subjectId',u.id,'subject',u.name,'kind',w.kind,'title',w.title,'due',w.due,
  'maximum',w.maximum,'submitted',a.submitted,'late',coalesce(a.late,false),'marks',a.marks,'instructions',w.instructions,
  'closed',w.kind='Quiz' AND w.due<campus.school_day(),
  'questions',(SELECT coalesce(jsonb_agg((q.value-'answer')||jsonb_build_object('answer',
     CASE WHEN a.work_id IS NOT NULL AND w.due<campus.school_day() THEN q.value->'answer' END) ORDER BY q.ordinality),'[]')
   FROM jsonb_array_elements(w.questions) WITH ORDINALITY q),
  'submission',CASE WHEN a.work_id IS NOT NULL THEN jsonb_build_object('body',a.body,'link',a.link,'answers',a.answers,
   'submitted',a.submitted,'late',a.late,'marks',a.marks,'feedback',a.feedback,'version',a.version) END)
 FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id)=(campus.school_ctx(),k."sectionId") AND w.published
 JOIN campus.subjects u ON (u.school_id,u.id)=(w.school_id,w.subject_id)
 LEFT JOIN campus.learning_submissions a ON (a.school_id,a.work_id,a.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
 WHERE k.id=student AND w.id=work
$$;

-- Only the student's own sign-in writes. A parent has a relationship, so they are turned away here too.
CREATE FUNCTION campus.finish_lesson(student uuid, lesson uuid, done boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE enrolment uuid;
BEGIN
 SELECT k."enrolmentId" INTO enrolment FROM campus.family_children() k
 JOIN campus.learning_lessons s ON (s.school_id,s.id)=(campus.school_ctx(),lesson) AND s.published
 JOIN campus.learning_units x ON (x.school_id,x.id,x.year,x.grade)=(s.school_id,s.unit_id,k.year,k.grade)
 WHERE k.id=student AND k.active AND k.relationship IS NULL
  AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=x.subject_id);
 IF enrolment IS NULL THEN RETURN false; END IF;
 IF done THEN
  INSERT INTO campus.learning_progress(school_id,lesson_id,enrolment_id)
  VALUES(campus.school_ctx(),lesson,enrolment) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM campus.learning_progress p WHERE (p.school_id,p.lesson_id,p.enrolment_id)=(campus.school_ctx(),lesson,enrolment);
 END IF;
 RETURN true;
END $$;
-- Returns Saved, or why nothing was saved. The shared lock keeps the questions still while a quiz is marked.
CREATE FUNCTION campus.submit_work(student uuid, work uuid, answer text, address text, choices jsonb, seen integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 enrolment uuid; task campus.learning_work; old campus.learning_submissions; score integer;
BEGIN
 SELECT k."enrolmentId" INTO enrolment FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id,w.id)=(campus.school_ctx(),k."sectionId",work)
 WHERE k.id=student AND k.active AND k.relationship IS NULL;
 IF enrolment IS NULL THEN RETURN 'Missing'; END IF;
 SELECT * INTO task FROM campus.learning_work w WHERE (w.school_id,w.id)=(campus.school_ctx(),work) FOR SHARE;
 IF NOT FOUND OR NOT task.published THEN RETURN 'Missing'; END IF;
 SELECT * INTO old FROM campus.learning_submissions a
  WHERE (a.school_id,a.work_id,a.enrolment_id)=(campus.school_ctx(),work,enrolment) FOR UPDATE;
 IF old.work_id IS NOT NULL AND (old.body,old.link,old.answers)=(answer,address,choices)
  AND old.version IN (seen,seen+1) THEN RETURN 'Saved'; END IF;
 IF task.kind='Quiz' THEN
  IF old.work_id IS NOT NULL THEN RETURN 'Answered'; END IF;
  IF task.due<campus.school_day() THEN RETURN 'Closed'; END IF;
  IF answer<>'' OR address<>'' OR jsonb_array_length(choices)<>jsonb_array_length(task.questions) THEN RETURN 'Invalid'; END IF;
  SELECT coalesce(sum((q.value->>'marks')::int) FILTER(WHERE q.value->'answer'=choices->(q.ordinality::int-1)),0) INTO score
  FROM jsonb_array_elements(task.questions) WITH ORDINALITY q;
 ELSE
  IF (answer='' AND address='') OR choices<>'[]'::jsonb THEN RETURN 'Invalid'; END IF;
  IF old.marks IS NOT NULL THEN RETURN 'Marked'; END IF;
 END IF;
 IF coalesce(old.version,0)<>seen THEN RETURN 'Changed'; END IF;
 INSERT INTO campus.learning_submissions AS a(school_id,work_id,enrolment_id,body,link,answers,late,marks)
 VALUES(campus.school_ctx(),work,enrolment,answer,address,choices,task.due<campus.school_day(),score)
 ON CONFLICT(school_id,work_id,enrolment_id) DO UPDATE SET body=excluded.body,link=excluded.link,late=excluded.late,
  submitted=now(),version=a.version+1 WHERE a.version=seen;
 IF NOT FOUND THEN RETURN 'Changed'; END IF;
 RETURN 'Saved';
END $$;
REVOKE ALL ON FUNCTION campus.learner_subjects(uuid),campus.learner_record(uuid,date),campus.learner_course(uuid,uuid),
 campus.learner_work(uuid,uuid),campus.finish_lesson(uuid,uuid,boolean),campus.submit_work(uuid,uuid,text,text,jsonb,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.learner_record(uuid,date),campus.learner_course(uuid,uuid),campus.learner_work(uuid,uuid),
 campus.finish_lesson(uuid,uuid,boolean),campus.submit_work(uuid,uuid,text,text,jsonb,integer) TO campus_api;
