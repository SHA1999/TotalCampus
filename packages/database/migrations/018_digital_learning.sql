-- Files, online classes, discussion, timed quizzes, a question bank and self-paced courses.
CREATE FUNCTION campus.learning_year() RETURNS integer LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT extract(year FROM campus.school_day()-interval '3 months')::integer $$;

-- A course that any student in a range of classes can take at their own pace.
CREATE TABLE campus.learning_courses (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  title text NOT NULL CHECK(length(title) BETWEEN 2 AND 120),
  summary text NOT NULL DEFAULT '' CHECK(length(summary)<=2000),
  first_grade integer NOT NULL, last_grade integer NOT NULL,
  published boolean NOT NULL DEFAULT false,
  -- An optional final test, in the same shape as quiz questions, and the percentage that passes it.
  questions jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(questions)='array'),
  pass integer NOT NULL DEFAULT 60 CHECK(pass BETWEEN 1 AND 100),
  actor text NOT NULL, version integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,first_grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,last_grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(first_grade<=last_grade)
);
-- One row for each student who has started. The names stay as they were on the certificate.
CREATE TABLE campus.learning_joins (
  school_id text NOT NULL, course_id uuid NOT NULL, student_id uuid NOT NULL,
  joined timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0, best integer CHECK(best BETWEEN 0 AND 100),
  finished timestamptz, code text, student_name text, course_title text,
  PRIMARY KEY(school_id,course_id,student_id), UNIQUE(school_id,code),
  FOREIGN KEY(school_id,course_id) REFERENCES campus.learning_courses,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  CHECK(num_nonnulls(finished,code,student_name,course_title) IN (0,4))
);
CREATE INDEX joins_by_student ON campus.learning_joins(school_id,student_id);
-- A unit belongs either to a subject in one class and year, or to a self-paced course.
ALTER TABLE campus.learning_units ALTER COLUMN year DROP NOT NULL, ALTER COLUMN grade DROP NOT NULL,
  ALTER COLUMN subject_id DROP NOT NULL, ADD COLUMN course_id uuid,
  ADD FOREIGN KEY(school_id,course_id) REFERENCES campus.learning_courses,
  ADD CHECK(num_nonnulls(year,grade,subject_id)=CASE WHEN course_id IS NULL THEN 3 ELSE 0 END);
CREATE INDEX units_by_open_course ON campus.learning_units(school_id,course_id,position) WHERE course_id IS NOT NULL;

-- The usual online link of a class, and whether its students may post.
CREATE TABLE campus.learning_rooms (
  school_id text NOT NULL, section_id uuid NOT NULL, subject_id uuid NOT NULL,
  meeting text NOT NULL DEFAULT '' CHECK(meeting='' OR (meeting ~* '^https://' AND length(meeting)<=500)),
  discussion boolean NOT NULL DEFAULT true,
  actor text NOT NULL, version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,section_id,subject_id),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
-- A lecture can use its own link instead, and keeps its recording.
ALTER TABLE campus.learning_lectures
  ADD COLUMN meeting text NOT NULL DEFAULT '' CHECK(meeting='' OR (meeting ~* '^https://' AND length(meeting)<=500)),
  ADD COLUMN recording text NOT NULL DEFAULT '' CHECK(recording='' OR (recording ~* '^https://' AND length(recording)<=500));

CREATE TABLE campus.learning_posts (
  school_id text NOT NULL, id uuid NOT NULL, section_id uuid NOT NULL, subject_id uuid NOT NULL,
  parent_id uuid, announcement boolean NOT NULL DEFAULT false,
  body text NOT NULL CHECK(length(body) BETWEEN 1 AND 3000),
  actor text NOT NULL,
  -- Set when a student wrote it.
  enrolment_id uuid,
  created timestamptz NOT NULL DEFAULT now(), removed boolean NOT NULL DEFAULT false,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,parent_id) REFERENCES campus.learning_posts,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments,
  CHECK(NOT announcement OR (parent_id IS NULL AND enrolment_id IS NULL))
);
CREATE INDEX posts_by_class ON campus.learning_posts(school_id,section_id,subject_id,created);
CREATE INDEX posts_by_parent ON campus.learning_posts(school_id,parent_id) WHERE parent_id IS NOT NULL;

-- Questions kept for later quizzes, shared by everyone who teaches the subject in that class.
CREATE TABLE campus.learning_questions (
  school_id text NOT NULL, id uuid NOT NULL, grade integer NOT NULL, subject_id uuid NOT NULL,
  topic text NOT NULL DEFAULT '' CHECK(length(topic)<=80),
  question jsonb NOT NULL CHECK(jsonb_typeof(question)='object'),
  actor text NOT NULL, version integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,grade) REFERENCES campus.courses,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX questions_by_subject ON campus.learning_questions(school_id,grade,subject_id,created);

-- A quiz can have a time limit, and can show its questions in a different order to each student.
ALTER TABLE campus.learning_work ADD COLUMN minutes smallint CHECK(minutes BETWEEN 1 AND 300),
  ADD COLUMN shuffle boolean NOT NULL DEFAULT false,
  ADD CHECK(kind='Quiz' OR (minutes IS NULL AND NOT shuffle));
CREATE TABLE campus.learning_attempts (
  school_id text NOT NULL, work_id uuid NOT NULL, enrolment_id uuid NOT NULL,
  started timestamptz NOT NULL DEFAULT now(), ends timestamptz NOT NULL,
  -- Saved while the student works, so a lost connection does not lose them.
  answers jsonb NOT NULL CHECK(jsonb_typeof(answers)='array'),
  PRIMARY KEY(school_id,work_id,enrolment_id),
  FOREIGN KEY(school_id,work_id) REFERENCES campus.learning_work,
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments
);
CREATE INDEX attempts_by_end ON campus.learning_attempts(school_id,ends);

-- A file is stored once in encrypted parts. Attachments say where it appears, so copied lessons share it.
CREATE TABLE campus.learning_files (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 160 AND name !~ '[/\\[:cntrl:]]'),
  kind text NOT NULL DEFAULT '', bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 209715200),
  ready boolean NOT NULL DEFAULT false,
  owner text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,owner) REFERENCES campus.memberships,
  CHECK(NOT ready OR kind<>'')
);
CREATE INDEX files_by_owner ON campus.learning_files(school_id,owner,created);
CREATE TABLE campus.learning_file_parts (
  school_id text NOT NULL, file_id uuid NOT NULL, part smallint NOT NULL CHECK(part>=0),
  payload bytea NOT NULL,
  PRIMARY KEY(school_id,file_id,part),
  FOREIGN KEY(school_id,file_id) REFERENCES campus.learning_files ON DELETE CASCADE
);
-- Encrypted bytes do not compress.
ALTER TABLE campus.learning_file_parts ALTER COLUMN payload SET STORAGE EXTERNAL;
CREATE TABLE campus.learning_attachments (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), file_id uuid NOT NULL,
  -- One place: a lesson, classwork, a student's answer to classwork, or a lecture.
  lesson_id uuid, work_id uuid, enrolment_id uuid, section_id uuid, day date, period smallint,
  position smallint NOT NULL,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,file_id) REFERENCES campus.learning_files,
  FOREIGN KEY(school_id,lesson_id) REFERENCES campus.learning_lessons ON DELETE CASCADE,
  FOREIGN KEY(school_id,work_id) REFERENCES campus.learning_work ON DELETE CASCADE,
  FOREIGN KEY(school_id,work_id,enrolment_id) REFERENCES campus.learning_submissions ON DELETE CASCADE,
  FOREIGN KEY(school_id,section_id,day,period) REFERENCES campus.learning_lectures ON DELETE CASCADE,
  CHECK(num_nonnulls(lesson_id,work_id,section_id)=1),
  CHECK(enrolment_id IS NULL OR work_id IS NOT NULL),
  CHECK(num_nonnulls(section_id,day,period) IN (0,3))
);
CREATE INDEX attachments_by_file ON campus.learning_attachments(school_id,file_id);
CREATE INDEX attachments_by_lesson ON campus.learning_attachments(school_id,lesson_id) WHERE lesson_id IS NOT NULL;
CREATE INDEX attachments_by_work ON campus.learning_attachments(school_id,work_id,enrolment_id) WHERE work_id IS NOT NULL;
CREATE INDEX attachments_by_lecture ON campus.learning_attachments(school_id,section_id,day,period) WHERE section_id IS NOT NULL;

-- Managers and course creators write every course. A teacher writes the ones they created.
CREATE FUNCTION campus.authors_catalog(course uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.learning_manager() OR campus.has_role(ARRAY['Course Creator']) OR (campus.has_role(ARRAY['Education User'])
  AND EXISTS(SELECT FROM campus.learning_courses c WHERE c.school_id=campus.school_ctx() AND c.id=course AND c.actor=campus.user_ctx()))
$$;
CREATE OR REPLACE FUNCTION campus.authors_unit(unit uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_units u WHERE u.school_id=campus.school_ctx() AND u.id=unit AND
  CASE WHEN u.course_id IS NULL THEN campus.authors_course(u.year,u.grade,u.subject_id) ELSE campus.authors_catalog(u.course_id) END)
$$;
CREATE FUNCTION campus.ready_file(file uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_files f WHERE f.school_id=campus.school_ctx() AND f.id=file AND f.ready)
$$;
CREATE FUNCTION campus.attaches(lesson uuid, work uuid, section uuid, on_day date, at_period smallint) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT CASE
  WHEN lesson IS NOT NULL THEN EXISTS(SELECT FROM campus.learning_lessons l
   WHERE l.school_id=campus.school_ctx() AND l.id=lesson AND campus.authors_unit(l.unit_id))
  WHEN work IS NOT NULL THEN EXISTS(SELECT FROM campus.learning_work w
   WHERE w.school_id=campus.school_ctx() AND w.id=work AND campus.teaches(w.section_id,w.subject_id))
  ELSE EXISTS(SELECT FROM campus.learning_lectures l WHERE l.school_id=campus.school_ctx() AND l.section_id=section
   AND l.day=on_day AND l.period=at_period AND campus.teaches(l.section_id,l.subject_id)) END
$$;
-- The files in one place. Staff see them through row security. Family functions check the place first.
CREATE FUNCTION campus.attached(lesson uuid, work uuid, enrolment uuid, section uuid, on_day date, at_period smallint) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',f.id,'name',f.name,'kind',f.kind,'bytes',f.bytes) ORDER BY a.position,a.id),'[]')
 FROM campus.learning_attachments a JOIN campus.learning_files f ON (f.school_id,f.id)=(a.school_id,a.file_id)
 WHERE a.school_id=campus.school_ctx() AND (
  (lesson IS NOT NULL AND a.lesson_id=lesson)
  OR (work IS NOT NULL AND a.work_id=work AND a.enrolment_id IS NOT DISTINCT FROM enrolment)
  OR (section IS NOT NULL AND a.section_id=section AND a.day=on_day AND a.period=at_period))
$$;

-- Whether a student may take a self-paced course. One already started stays open after a change of class.
CREATE FUNCTION campus.takes_course(student uuid, in_grade integer, course uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_courses c WHERE c.school_id=campus.school_ctx() AND c.id=course AND c.published
  AND (in_grade BETWEEN c.first_grade AND c.last_grade OR EXISTS(SELECT FROM campus.learning_joins j
   WHERE (j.school_id,j.course_id,j.student_id)=(c.school_id,c.id,student))))
$$;
-- Whether a file appears somewhere that one of the caller's own children can open.
CREATE FUNCTION campus.sees_file(file uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_attachments a CROSS JOIN campus.family_children() k
  WHERE a.school_id=campus.school_ctx() AND a.file_id=file AND CASE
   WHEN a.lesson_id IS NOT NULL THEN EXISTS(SELECT FROM campus.learning_lessons s
     JOIN campus.learning_units x ON (x.school_id,x.id)=(s.school_id,s.unit_id)
     WHERE (s.school_id,s.id)=(a.school_id,a.lesson_id) AND s.published AND CASE
      WHEN x.course_id IS NOT NULL THEN campus.takes_course(k.id,k.grade,x.course_id)
      ELSE (x.year,x.grade)=(k.year,k.grade) AND EXISTS(SELECT FROM campus.learner_subjects(k.id) u WHERE u.id=x.subject_id) END)
   WHEN a.enrolment_id IS NOT NULL THEN a.enrolment_id=k."enrolmentId"
   WHEN a.work_id IS NOT NULL THEN EXISTS(SELECT FROM campus.learning_work w
     WHERE (w.school_id,w.id)=(a.school_id,a.work_id) AND w.published AND w.section_id=k."sectionId")
   ELSE a.section_id=k."sectionId" END)
$$;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['learning_courses','learning_joins','learning_rooms','learning_posts','learning_questions',
   'learning_attempts','learning_files','learning_file_parts','learning_attachments'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['learning_courses','learning_rooms'] LOOP
  EXECUTE format('CREATE POLICY learning_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.learning_staff()))',t);
 END LOOP;
END $$;
CREATE POLICY course_insert ON campus.learning_courses FOR INSERT TO campus_api WITH CHECK (school_id=campus.school_ctx()
 AND campus.has_role(ARRAY['Admin','ERP Admin','Moderator','Course Creator','Education User']) AND actor=campus.user_ctx());
CREATE POLICY course_update ON campus.learning_courses FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_catalog(id)) WITH CHECK (school_id=campus.school_ctx() AND campus.authors_catalog(id));
CREATE POLICY course_delete ON campus.learning_courses FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_catalog(id));
CREATE POLICY course_unit ON campus.learning_units FOR ALL TO campus_api
 USING (school_id=campus.school_ctx() AND course_id IS NOT NULL AND campus.authors_catalog(course_id))
 WITH CHECK (school_id=campus.school_ctx() AND course_id IS NOT NULL AND campus.authors_catalog(course_id));
CREATE POLICY join_read ON campus.learning_joins FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_catalog(course_id));
CREATE POLICY room_insert ON campus.learning_rooms FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id) AND actor=campus.user_ctx());
CREATE POLICY room_update ON campus.learning_rooms FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id) AND actor=campus.user_ctx());
CREATE POLICY post_read ON campus.learning_posts FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id));
CREATE POLICY post_insert ON campus.learning_posts FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id) AND actor=campus.user_ctx() AND enrolment_id IS NULL);
CREATE POLICY post_update ON campus.learning_posts FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.teaches(section_id,subject_id));
CREATE POLICY question_read ON campus.learning_questions FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_course(campus.learning_year(),grade,subject_id));
CREATE POLICY question_insert ON campus.learning_questions FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_course(campus.learning_year(),grade,subject_id) AND actor=campus.user_ctx());
CREATE POLICY question_update ON campus.learning_questions FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_course(campus.learning_year(),grade,subject_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_course(campus.learning_year(),grade,subject_id));
CREATE POLICY question_delete ON campus.learning_questions FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_course(campus.learning_year(),grade,subject_id));
CREATE POLICY attempt_read ON campus.learning_attempts FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.marks_work(work_id));
CREATE POLICY attachment_read ON campus.learning_attachments FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.learning_staff()) AND (work_id IS NULL OR campus.marks_work(work_id)));
CREATE POLICY attachment_insert ON campus.learning_attachments FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND enrolment_id IS NULL AND campus.ready_file(file_id)
  AND campus.attaches(lesson_id,work_id,section_id,day,period));
CREATE POLICY attachment_update ON campus.learning_attachments FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND enrolment_id IS NULL AND campus.attaches(lesson_id,work_id,section_id,day,period))
 WITH CHECK (school_id=campus.school_ctx() AND enrolment_id IS NULL AND campus.attaches(lesson_id,work_id,section_id,day,period));
CREATE POLICY attachment_delete ON campus.learning_attachments FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND enrolment_id IS NULL AND campus.attaches(lesson_id,work_id,section_id,day,period));
CREATE POLICY file_read ON campus.learning_files FOR SELECT TO campus_api USING (school_id=campus.school_ctx() AND (owner=campus.user_ctx()
 OR EXISTS(SELECT FROM campus.learning_attachments a WHERE a.school_id=learning_files.school_id AND a.file_id=learning_files.id)
 OR campus.sees_file(id)));
CREATE POLICY file_insert ON campus.learning_files FOR INSERT TO campus_api WITH CHECK (school_id=campus.school_ctx()
 AND owner=campus.user_ctx() AND NOT ready AND (campus.learning_staff() OR campus.has_role(ARRAY['Student'])));
CREATE POLICY file_update ON campus.learning_files FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND owner=campus.user_ctx() AND NOT ready)
 WITH CHECK (school_id=campus.school_ctx() AND owner=campus.user_ctx());
CREATE POLICY part_read ON campus.learning_file_parts FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND EXISTS(SELECT FROM campus.learning_files f WHERE f.school_id=learning_file_parts.school_id AND f.id=learning_file_parts.file_id));
CREATE POLICY part_insert ON campus.learning_file_parts FOR INSERT TO campus_api WITH CHECK (school_id=campus.school_ctx()
 AND EXISTS(SELECT FROM campus.learning_files f WHERE f.school_id=learning_file_parts.school_id AND f.id=learning_file_parts.file_id
  AND f.owner=campus.user_ctx() AND NOT f.ready));

GRANT SELECT ON campus.learning_courses,campus.learning_joins,campus.learning_rooms,campus.learning_posts,campus.learning_questions,
 campus.learning_attempts,campus.learning_files,campus.learning_file_parts,campus.learning_attachments TO campus_api;
GRANT INSERT(school_id,id,title,summary,first_grade,last_grade,published,questions,pass,actor),
 UPDATE(title,summary,first_grade,last_grade,published,questions,pass,version),DELETE ON campus.learning_courses TO campus_api;
GRANT INSERT(course_id) ON campus.learning_units TO campus_api;
GRANT INSERT(school_id,section_id,subject_id,meeting,discussion,actor),UPDATE(meeting,discussion,actor,version) ON campus.learning_rooms TO campus_api;
GRANT INSERT(meeting,recording),UPDATE(meeting,recording) ON campus.learning_lectures TO campus_api;
GRANT INSERT(school_id,id,section_id,subject_id,parent_id,announcement,body,actor),UPDATE(removed) ON campus.learning_posts TO campus_api;
GRANT INSERT(school_id,id,grade,subject_id,topic,question,actor),UPDATE(topic,question,version),DELETE ON campus.learning_questions TO campus_api;
GRANT INSERT(minutes,shuffle),UPDATE(minutes,shuffle) ON campus.learning_work TO campus_api;
GRANT INSERT(school_id,id,name,bytes,owner),UPDATE(kind,ready) ON campus.learning_files TO campus_api;
GRANT INSERT(school_id,file_id,part,payload) ON campus.learning_file_parts TO campus_api;
GRANT INSERT(school_id,file_id,lesson_id,work_id,section_id,day,period,position),UPDATE(position),DELETE ON campus.learning_attachments TO campus_api;

-- Removes uploads that were never attached, or whose last place was deleted.
CREATE FUNCTION campus.clean_files() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM campus.learning_files f WHERE f.school_id=campus.school_ctx() AND f.created<now()-interval '1 day'
  AND NOT EXISTS(SELECT FROM campus.learning_attachments a WHERE (a.school_id,a.file_id)=(f.school_id,f.id))
$$;

CREATE FUNCTION campus.quiz_score(questions jsonb, choices jsonb) RETURNS integer
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(sum((q.value->>'marks')::int) FILTER(WHERE q.value->'answer'=choices->(q.ordinality::int-1)),0)::int
 FROM jsonb_array_elements(questions) WITH ORDINALITY q
$$;
-- Hands in the saved answers of every timed quiz that ran out. One minute covers a slow connection.
CREATE FUNCTION campus.finish_attempts() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO campus.learning_submissions(school_id,work_id,enrolment_id,answers,submitted,late,marks)
 SELECT t.school_id,t.work_id,t.enrolment_id,t.answers,t.ends,false,campus.quiz_score(w.questions,t.answers)
 FROM campus.learning_attempts t JOIN campus.learning_work w ON (w.school_id,w.id)=(t.school_id,t.work_id)
 WHERE t.school_id=campus.school_ctx() AND t.ends<now()-interval '1 minute' AND NOT EXISTS(
  SELECT FROM campus.learning_submissions a WHERE (a.school_id,a.work_id,a.enrolment_id)=(t.school_id,t.work_id,t.enrolment_id))
 ON CONFLICT DO NOTHING
$$;

-- The week gains online links, recordings and files. Only the student's own sign-in receives a link to join.
CREATE OR REPLACE FUNCTION campus.learner_record(student uuid, monday date) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH child AS MATERIALIZED (
  SELECT c.*,campus.school_ctx() AS school,c.active AND c.relationship IS NULL AS own FROM campus.family_children() c WHERE c.id=student
 )
 SELECT jsonb_build_object(
  'own',k.own,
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
  'rooms',(SELECT coalesce(jsonb_agg(jsonb_build_object('sectionId',o.section_id,'subjectId',o.subject_id,
      'meeting',CASE WHEN k.own OR o.meeting='' THEN o.meeting ELSE 'hidden' END)),'[]')
    FROM campus.learning_rooms o WHERE o.school_id=k.school AND o.section_id=k."sectionId"),
  'lectures',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',l.day,'period',l.period,'sectionId',l.section_id,
      'grade',k.grade,'section',k.section,'subjectId',u.id,'subject',u.name,'topic',l.topic,'note',l.note,
      'lessonId',(SELECT s.id FROM campus.learning_lessons s WHERE (s.school_id,s.id)=(l.school_id,l.lesson_id) AND s.published),
      'meeting',CASE WHEN k.own OR l.meeting='' THEN l.meeting ELSE 'hidden' END,'recording',l.recording,
      'files',campus.attached(NULL,NULL,NULL,l.section_id,l.day,l.period),'version',l.version)),'[]')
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
      'due',w.due,'maximum',w.maximum,'minutes',w.minutes,'submitted',a.submitted,'late',coalesce(a.late,false),'marks',a.marks)
      ORDER BY w.due,w.created,w.id),'[]')
    FROM campus.learning_work w JOIN campus.subjects u ON (u.school_id,u.id)=(w.school_id,w.subject_id)
    LEFT JOIN campus.learning_submissions a ON (a.school_id,a.work_id,a.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
    WHERE w.school_id=k.school AND w.section_id=k."sectionId" AND w.published),
  'announcements',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',n.id,'subjectId',n.subject_id,'subject',n.subject,
      'author',n.author,'body',n.body,'created',n.created) ORDER BY n.created DESC),'[]') FROM (
     SELECT p.id,p.subject_id,u.name AS subject,m.display_name AS author,p.body,p.created FROM campus.learning_posts p
     JOIN campus.subjects u ON (u.school_id,u.id)=(p.school_id,p.subject_id)
     JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.actor)
     WHERE p.school_id=k.school AND p.section_id=k."sectionId" AND p.announcement AND NOT p.removed
      AND p.created>now()-interval '14 days' ORDER BY p.created DESC LIMIT 5) n)
 ) FROM child k
$$;
CREATE OR REPLACE FUNCTION campus.learner_course(student uuid, subject uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons)
    ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body,'link',s.link,
      'files',campus.attached(s.id,NULL,NULL,NULL,NULL,NULL),'finished',p.lesson_id IS NOT NULL)
      ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s
    LEFT JOIN campus.learning_progress p ON (p.school_id,p.lesson_id,p.enrolment_id)=(s.school_id,s.id,k."enrolmentId")
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published) n
   WHERE (x.school_id,x.year,x.grade,x.subject_id)=(campus.school_ctx(),k.year,k.grade,subject) AND n.lessons IS NOT NULL))
 FROM campus.family_children() k WHERE k.id=student AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=subject)
$$;
-- The questions of a timed quiz stay hidden until the student starts it. "at" is the place of each question in the
-- answers, because a shuffled quiz lists its questions in a different order.
CREATE OR REPLACE FUNCTION campus.learner_work(student uuid, work uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',w.id,'subjectId',u.id,'subject',u.name,'kind',w.kind,'title',w.title,'due',w.due,
  'maximum',w.maximum,'minutes',w.minutes,'submitted',a.submitted,'late',coalesce(a.late,false),'marks',a.marks,
  'instructions',w.instructions,'files',campus.attached(NULL,w.id,NULL,NULL,NULL,NULL),
  'closed',w.kind='Quiz' AND w.due<campus.school_day(),
  'count',jsonb_array_length(w.questions),
  'attempt',CASE WHEN t.work_id IS NOT NULL AND a.work_id IS NULL THEN jsonb_build_object('answers',t.answers,
    'seconds',greatest(0,ceil(extract(epoch FROM t.ends-now()))::int)) END,
  'questions',CASE WHEN w.minutes IS NOT NULL AND t.work_id IS NULL AND a.work_id IS NULL THEN '[]'::jsonb ELSE
   (SELECT coalesce(jsonb_agg((q.value-'answer')||jsonb_build_object('at',q.ordinality-1,'answer',
     CASE WHEN a.work_id IS NOT NULL AND w.due<campus.school_day() THEN q.value->'answer' END)
     ORDER BY CASE WHEN w.shuffle THEN md5(k."enrolmentId"::text||q.ordinality) END,q.ordinality),'[]')
   FROM jsonb_array_elements(w.questions) WITH ORDINALITY q) END,
  'submission',CASE WHEN a.work_id IS NOT NULL THEN jsonb_build_object('body',a.body,'link',a.link,'answers',a.answers,
   'files',campus.attached(NULL,w.id,a.enrolment_id,NULL,NULL,NULL),
   'submitted',a.submitted,'late',a.late,'marks',a.marks,'feedback',a.feedback,'version',a.version) END)
 FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id)=(campus.school_ctx(),k."sectionId") AND w.published
 JOIN campus.subjects u ON (u.school_id,u.id)=(w.school_id,w.subject_id)
 LEFT JOIN campus.learning_submissions a ON (a.school_id,a.work_id,a.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
 LEFT JOIN campus.learning_attempts t ON (t.school_id,t.work_id,t.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
 WHERE k.id=student AND w.id=work
$$;

-- Starts the clock of a timed quiz once. It never runs past the end of the due date.
CREATE FUNCTION campus.start_work(student uuid, work uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE enrolment uuid; task campus.learning_work;
BEGIN
 SELECT k."enrolmentId" INTO enrolment FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id,w.id)=(campus.school_ctx(),k."sectionId",work)
 WHERE k.id=student AND k.active AND k.relationship IS NULL;
 IF enrolment IS NULL THEN RETURN 'Missing'; END IF;
 SELECT * INTO task FROM campus.learning_work w WHERE (w.school_id,w.id)=(campus.school_ctx(),work) FOR SHARE;
 IF NOT FOUND OR NOT task.published OR task.minutes IS NULL THEN RETURN 'Missing'; END IF;
 IF EXISTS(SELECT FROM campus.learning_attempts t WHERE (t.school_id,t.work_id,t.enrolment_id)=(task.school_id,work,enrolment)) THEN
  RETURN 'Saved'; END IF;
 IF EXISTS(SELECT FROM campus.learning_submissions a WHERE (a.school_id,a.work_id,a.enrolment_id)=(task.school_id,work,enrolment)) THEN
  RETURN 'Answered'; END IF;
 IF task.due<campus.school_day() THEN RETURN 'Closed'; END IF;
 INSERT INTO campus.learning_attempts(school_id,work_id,enrolment_id,ends,answers)
 VALUES(task.school_id,work,enrolment,
  least(now()+task.minutes*interval '1 minute',(task.due+1)::timestamp AT TIME ZONE 'Asia/Kolkata'),
  (SELECT jsonb_agg(NULL::int) FROM jsonb_array_elements(task.questions))) ON CONFLICT DO NOTHING;
 RETURN 'Saved';
END $$;
-- Keeps the answers so far. Returns false once the time is over or the quiz is handed in.
CREATE FUNCTION campus.save_answers(student uuid, work uuid, choices jsonb) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.learning_attempts t SET answers=choices FROM campus.family_children() k
 WHERE k.id=student AND k.active AND k.relationship IS NULL
  AND (t.school_id,t.work_id,t.enrolment_id)=(campus.school_ctx(),work,k."enrolmentId") AND now()<=t.ends+interval '1 minute'
  AND jsonb_array_length(choices)=jsonb_array_length(t.answers)
  AND NOT EXISTS(SELECT FROM campus.learning_submissions a WHERE (a.school_id,a.work_id,a.enrolment_id)=(t.school_id,t.work_id,t.enrolment_id));
 RETURN FOUND;
END $$;
DROP FUNCTION campus.submit_work(uuid,uuid,text,text,jsonb,integer);
CREATE FUNCTION campus.submit_work(student uuid, work uuid, answer text, address text, choices jsonb, papers uuid[], seen integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 enrolment uuid; task campus.learning_work; old campus.learning_submissions; score integer; held uuid[];
BEGIN
 SELECT k."enrolmentId" INTO enrolment FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id,w.id)=(campus.school_ctx(),k."sectionId",work)
 WHERE k.id=student AND k.active AND k.relationship IS NULL;
 IF enrolment IS NULL THEN RETURN 'Missing'; END IF;
 SELECT * INTO task FROM campus.learning_work w WHERE (w.school_id,w.id)=(campus.school_ctx(),work) FOR SHARE;
 IF NOT FOUND OR NOT task.published THEN RETURN 'Missing'; END IF;
 SELECT * INTO old FROM campus.learning_submissions a
  WHERE (a.school_id,a.work_id,a.enrolment_id)=(campus.school_ctx(),work,enrolment) FOR UPDATE;
 held:=ARRAY(SELECT a.file_id FROM campus.learning_attachments a
  WHERE (a.school_id,a.work_id,a.enrolment_id)=(campus.school_ctx(),work,enrolment) ORDER BY a.position,a.id);
 IF old.work_id IS NOT NULL AND (old.body,old.link,old.answers)=(answer,address,choices) AND held=papers
  AND old.version IN (seen,seen+1) THEN RETURN 'Saved'; END IF;
 IF task.kind='Quiz' THEN
  IF old.work_id IS NOT NULL THEN RETURN 'Answered'; END IF;
  IF task.minutes IS NOT NULL THEN
   IF NOT EXISTS(SELECT FROM campus.learning_attempts t WHERE (t.school_id,t.work_id,t.enrolment_id)=(task.school_id,work,enrolment)
    AND now()<=t.ends+interval '1 minute') THEN RETURN 'Time'; END IF;
  ELSIF task.due<campus.school_day() THEN RETURN 'Closed'; END IF;
  IF answer<>'' OR address<>'' OR cardinality(papers)>0 OR jsonb_array_length(choices)<>jsonb_array_length(task.questions) THEN
   RETURN 'Invalid'; END IF;
  score:=campus.quiz_score(task.questions,choices);
 ELSE
  IF (answer='' AND address='' AND cardinality(papers)=0) OR choices<>'[]'::jsonb THEN RETURN 'Invalid'; END IF;
  IF old.marks IS NOT NULL THEN RETURN 'Marked'; END IF;
  -- A student hands in only files they uploaded.
  IF cardinality(papers)>10 OR (SELECT count(DISTINCT f.id) FROM campus.learning_files f WHERE f.school_id=campus.school_ctx()
   AND f.id=ANY(papers) AND f.ready AND f.owner=campus.user_ctx())<>cardinality(papers) THEN RETURN 'Files'; END IF;
 END IF;
 IF coalesce(old.version,0)<>seen THEN RETURN 'Changed'; END IF;
 INSERT INTO campus.learning_submissions AS a(school_id,work_id,enrolment_id,body,link,answers,late,marks)
 VALUES(campus.school_ctx(),work,enrolment,answer,address,choices,task.minutes IS NULL AND task.due<campus.school_day(),score)
 ON CONFLICT(school_id,work_id,enrolment_id) DO UPDATE SET body=excluded.body,link=excluded.link,late=excluded.late,
  submitted=now(),version=a.version+1 WHERE a.version=seen;
 IF NOT FOUND THEN RETURN 'Changed'; END IF;
 DELETE FROM campus.learning_attachments a WHERE (a.school_id,a.work_id,a.enrolment_id)=(campus.school_ctx(),work,enrolment);
 INSERT INTO campus.learning_attachments(school_id,file_id,work_id,enrolment_id,position)
 SELECT campus.school_ctx(),p.id,work,enrolment,p.n FROM unnest(papers) WITH ORDINALITY p(id,n);
 RETURN 'Saved';
END $$;

-- Posts in one subject. Parents read what teachers announce, not what other children write.
CREATE FUNCTION campus.learner_posts(student uuid, subject uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
  'post',k.active AND k.relationship IS NULL AND coalesce((SELECT o.discussion FROM campus.learning_rooms o
    WHERE (o.school_id,o.section_id,o.subject_id)=(campus.school_ctx(),k."sectionId",subject)),true),
  'posts',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'parentId',p.parent_id,'announcement',p.announcement,
     'author',coalesce(s.name,m.display_name),'staff',p.enrolment_id IS NULL,'mine',p.actor=campus.user_ctx(),
     'body',CASE WHEN p.removed THEN '' ELSE p.body END,'created',p.created,'removed',p.removed) ORDER BY p.created,p.id),'[]')
   FROM campus.learning_posts p JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.actor)
   LEFT JOIN campus.annual_enrolments e ON (e.school_id,e.id)=(p.school_id,p.enrolment_id)
   LEFT JOIN campus.students s ON (s.school_id,s.id)=(e.school_id,e.student_id)
   WHERE p.school_id=campus.school_ctx() AND p.section_id=k."sectionId" AND p.subject_id=subject
    AND (k.relationship IS NULL OR (p.announcement AND NOT p.removed))))
 FROM campus.family_children() k WHERE k.id=student AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=subject)
$$;
CREATE FUNCTION campus.add_post(student uuid, subject uuid, post uuid, parent uuid, message text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE k record; old campus.learning_posts;
BEGIN
 SELECT * INTO k FROM campus.family_children() c WHERE c.id=student AND c.active AND c.relationship IS NULL
  AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=subject);
 IF NOT FOUND THEN RETURN 'Missing'; END IF;
 SELECT * INTO old FROM campus.learning_posts p WHERE (p.school_id,p.id)=(campus.school_ctx(),post);
 IF FOUND THEN
  RETURN CASE WHEN old.actor=campus.user_ctx() AND old.body=message AND old.section_id=k."sectionId" THEN 'Saved' ELSE 'Changed' END;
 END IF;
 IF EXISTS(SELECT FROM campus.learning_rooms o WHERE (o.school_id,o.section_id,o.subject_id)=(campus.school_ctx(),k."sectionId",subject)
  AND NOT o.discussion) THEN RETURN 'Off'; END IF;
 IF parent IS NOT NULL AND NOT EXISTS(SELECT FROM campus.learning_posts p WHERE (p.school_id,p.id,p.section_id,p.subject_id)=
  (campus.school_ctx(),parent,k."sectionId",subject) AND p.parent_id IS NULL AND NOT p.removed) THEN RETURN 'Missing'; END IF;
 IF (SELECT count(*) FROM campus.learning_posts p WHERE p.school_id=campus.school_ctx() AND p.actor=campus.user_ctx()
  AND p.created>now()-interval '1 hour')>=30 THEN RETURN 'Limit'; END IF;
 INSERT INTO campus.learning_posts(school_id,id,section_id,subject_id,parent_id,body,actor,enrolment_id)
 VALUES(campus.school_ctx(),post,k."sectionId",subject,parent,message,campus.user_ctx(),k."enrolmentId") ON CONFLICT DO NOTHING;
 RETURN 'Saved';
END $$;
CREATE FUNCTION campus.remove_post(student uuid, post uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.learning_posts p SET removed=true FROM campus.family_children() k
 WHERE k.id=student AND k.active AND k.relationship IS NULL AND (p.school_id,p.id,p.enrolment_id)=(campus.school_ctx(),post,k."enrolmentId")
  AND p.actor=campus.user_ctx();
 RETURN FOUND;
END $$;

-- Lessons a student has finished in a course count across school years.
CREATE FUNCTION campus.course_progress(student uuid, course uuid) RETURNS TABLE(lesson uuid, done boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,EXISTS(SELECT FROM campus.learning_progress p JOIN campus.annual_enrolments e ON (e.school_id,e.id)=(p.school_id,p.enrolment_id)
  WHERE (p.school_id,p.lesson_id)=(s.school_id,s.id) AND e.student_id=student)
 FROM campus.learning_units x JOIN campus.learning_lessons s ON (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published
 WHERE x.school_id=campus.school_ctx() AND x.course_id=course
$$;
CREATE FUNCTION campus.learner_catalog(student uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'summary',c.summary,'lessons',n.lessons,'finished',n.finished,
   'test',jsonb_array_length(c.questions),'pass',c.pass,'joined',j.joined,'attempts',coalesce(j.attempts,0),'best',j.best,
   'certificate',CASE WHEN j.finished IS NOT NULL THEN jsonb_build_object('code',j.code,'student',j.student_name,
     'course',j.course_title,'finished',j.finished) END) ORDER BY j.joined IS NULL,lower(c.title),c.id),'[]')
  FROM campus.learning_courses c
  LEFT JOIN campus.learning_joins j ON (j.school_id,j.course_id,j.student_id)=(c.school_id,c.id,student)
  CROSS JOIN LATERAL (SELECT count(*)::int AS lessons,count(*) FILTER(WHERE g.done)::int AS finished FROM campus.course_progress(student,c.id) g) n
  WHERE c.school_id=campus.school_ctx() AND campus.takes_course(student,k.grade,c.id))
 FROM campus.family_children() k WHERE k.id=student
$$;
CREATE FUNCTION campus.learner_open_course(student uuid, course uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
  'units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons) ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body,'link',s.link,
      'files',campus.attached(s.id,NULL,NULL,NULL,NULL,NULL),'finished',g.done) ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s JOIN campus.course_progress(student,course) g ON g.lesson=s.id
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id)) n
   WHERE x.school_id=campus.school_ctx() AND x.course_id=course AND n.lessons IS NOT NULL),
  -- The final test opens after every lesson is finished.
  'questions',CASE WHEN EXISTS(SELECT FROM campus.course_progress(student,course) g WHERE NOT g.done)
    OR NOT EXISTS(SELECT FROM campus.course_progress(student,course)) THEN '[]'::jsonb ELSE
   (SELECT coalesce(jsonb_agg((q.value-'answer')||jsonb_build_object('at',q.ordinality-1,'answer',NULL::int) ORDER BY q.ordinality),'[]')
    FROM campus.learning_courses c,jsonb_array_elements(c.questions) WITH ORDINALITY q WHERE (c.school_id,c.id)=(campus.school_ctx(),course)) END)
 FROM campus.family_children() k WHERE k.id=student AND campus.takes_course(student,k.grade,course)
$$;
-- Gives the certificate. Called only by the two functions below, after they check the student.
CREATE FUNCTION campus.complete_course(student uuid, course uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.learning_joins j SET finished=now(),code=upper(substr(replace(gen_random_uuid()::text,'-',''),1,10)),
  student_name=s.name,course_title=c.title
 FROM campus.students s,campus.learning_courses c
 WHERE (j.school_id,j.course_id,j.student_id)=(campus.school_ctx(),course,student) AND j.finished IS NULL
  AND (s.school_id,s.id)=(j.school_id,j.student_id) AND (c.school_id,c.id)=(j.school_id,j.course_id)
$$;
CREATE OR REPLACE FUNCTION campus.finish_lesson(student uuid, lesson uuid, done boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE enrolment uuid; course uuid;
BEGIN
 SELECT k."enrolmentId",x.course_id INTO enrolment,course FROM campus.family_children() k
 JOIN campus.learning_lessons s ON (s.school_id,s.id)=(campus.school_ctx(),lesson) AND s.published
 JOIN campus.learning_units x ON (x.school_id,x.id)=(s.school_id,s.unit_id)
 WHERE k.id=student AND k.active AND k.relationship IS NULL AND CASE
  WHEN x.course_id IS NOT NULL THEN campus.takes_course(student,k.grade,x.course_id)
  ELSE (x.year,x.grade)=(k.year,k.grade) AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=x.subject_id) END;
 IF enrolment IS NULL THEN RETURN false; END IF;
 IF done THEN
  INSERT INTO campus.learning_progress(school_id,lesson_id,enrolment_id)
  VALUES(campus.school_ctx(),lesson,enrolment) ON CONFLICT DO NOTHING;
 ELSE
  DELETE FROM campus.learning_progress p WHERE (p.school_id,p.lesson_id)=(campus.school_ctx(),lesson)
   AND p.enrolment_id IN (SELECT e.id FROM campus.annual_enrolments e WHERE (e.school_id,e.student_id)=(campus.school_ctx(),student)
    AND (e.id=enrolment OR course IS NOT NULL));
 END IF;
 IF course IS NOT NULL AND done THEN
  INSERT INTO campus.learning_joins(school_id,course_id,student_id) VALUES(campus.school_ctx(),course,student) ON CONFLICT DO NOTHING;
  IF NOT EXISTS(SELECT FROM campus.course_progress(student,course) g WHERE NOT g.done)
   AND EXISTS(SELECT FROM campus.learning_courses c WHERE (c.school_id,c.id)=(campus.school_ctx(),course) AND c.questions='[]'::jsonb) THEN
   PERFORM campus.complete_course(student,course);
  END IF;
 END IF;
 RETURN true;
END $$;
-- Marks the final test. Returns the percentage, or why it was not marked.
CREATE FUNCTION campus.take_course_test(student uuid, course uuid, choices jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE task campus.learning_courses; seat campus.learning_joins; score integer;
BEGIN
 IF NOT EXISTS(SELECT FROM campus.family_children() k WHERE k.id=student AND k.active AND k.relationship IS NULL
  AND campus.takes_course(student,k.grade,course)) THEN RETURN 'Missing'; END IF;
 SELECT * INTO task FROM campus.learning_courses c WHERE (c.school_id,c.id)=(campus.school_ctx(),course) FOR SHARE;
 SELECT * INTO seat FROM campus.learning_joins j WHERE (j.school_id,j.course_id,j.student_id)=(campus.school_ctx(),course,student) FOR UPDATE;
 IF NOT FOUND OR task.questions='[]'::jsonb OR EXISTS(SELECT FROM campus.course_progress(student,course) g WHERE NOT g.done) THEN
  RETURN 'Lessons'; END IF;
 IF seat.finished IS NOT NULL THEN RETURN coalesce(seat.best,100)::text; END IF;
 IF jsonb_array_length(choices)<>jsonb_array_length(task.questions) THEN RETURN 'Changed'; END IF;
 score:=floor(campus.quiz_score(task.questions,choices)*100.0/
  (SELECT sum((q->>'marks')::int) FROM jsonb_array_elements(task.questions) q));
 UPDATE campus.learning_joins j SET attempts=j.attempts+1,best=greatest(coalesce(j.best,0),score)
 WHERE (j.school_id,j.course_id,j.student_id)=(campus.school_ctx(),course,student);
 IF score>=task.pass THEN PERFORM campus.complete_course(student,course); END IF;
 RETURN score::text;
END $$;

REVOKE ALL ON FUNCTION campus.learning_year(),campus.authors_catalog(uuid),campus.ready_file(uuid),
 campus.attaches(uuid,uuid,uuid,date,smallint),campus.attached(uuid,uuid,uuid,uuid,date,smallint),
 campus.takes_course(uuid,integer,uuid),campus.sees_file(uuid),campus.clean_files(),campus.quiz_score(jsonb,jsonb),
 campus.finish_attempts(),campus.start_work(uuid,uuid),campus.save_answers(uuid,uuid,jsonb),
 campus.submit_work(uuid,uuid,text,text,jsonb,uuid[],integer),campus.learner_posts(uuid,uuid),
 campus.add_post(uuid,uuid,uuid,uuid,text),campus.remove_post(uuid,uuid),campus.course_progress(uuid,uuid),
 campus.learner_catalog(uuid),campus.learner_open_course(uuid,uuid),campus.complete_course(uuid,uuid),
 campus.take_course_test(uuid,uuid,jsonb) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.learning_year(),campus.authors_catalog(uuid),campus.ready_file(uuid),
 campus.attaches(uuid,uuid,uuid,date,smallint),campus.attached(uuid,uuid,uuid,uuid,date,smallint),campus.sees_file(uuid),
 campus.finish_attempts(),campus.start_work(uuid,uuid),campus.save_answers(uuid,uuid,jsonb),
 campus.submit_work(uuid,uuid,text,text,jsonb,uuid[],integer),campus.learner_posts(uuid,uuid),
 campus.add_post(uuid,uuid,uuid,uuid,text),campus.remove_post(uuid,uuid),campus.learner_catalog(uuid),
 campus.learner_open_course(uuid,uuid),campus.take_course_test(uuid,uuid,jsonb) TO campus_api;
GRANT EXECUTE ON FUNCTION campus.clean_files() TO campus_worker;
