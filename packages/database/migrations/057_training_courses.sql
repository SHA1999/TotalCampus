-- Mandatory and optional courses with video, slide and reading lessons, questions inside a lesson, and due dates.
ALTER TABLE campus.learning_courses
  -- A mandatory course belongs to every student it is published to. An optional one is there to choose.
  ADD COLUMN required boolean NOT NULL DEFAULT false,
  ADD COLUMN due date,
  -- Limits the course to the sections below, inside its range of classes.
  ADD COLUMN by_section boolean NOT NULL DEFAULT false,
  -- Each lesson opens after the one before it is finished.
  ADD COLUMN in_order boolean NOT NULL DEFAULT false,
  ADD COLUMN category text NOT NULL DEFAULT '' CHECK(length(category)<=40),
  -- What a student will be able to do after the course, one line each.
  ADD COLUMN outcomes jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(outcomes)='array'),
  ADD COLUMN cover_id uuid,
  ADD FOREIGN KEY(school_id,cover_id) REFERENCES campus.learning_files,
  ADD CHECK(due IS NULL OR required);
CREATE INDEX courses_by_cover ON campus.learning_courses(school_id,cover_id) WHERE cover_id IS NOT NULL;
CREATE TABLE campus.learning_course_sections (
  school_id text NOT NULL, course_id uuid NOT NULL, section_id uuid NOT NULL,
  PRIMARY KEY(school_id,course_id,section_id),
  FOREIGN KEY(school_id,course_id) REFERENCES campus.learning_courses ON DELETE CASCADE,
  -- The course keeps by_section, so deleting its last section never opens it to more students.
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections ON DELETE CASCADE
);
CREATE INDEX course_sections_by_section ON campus.learning_course_sections(school_id,section_id);

ALTER TABLE campus.learning_lessons
  ADD COLUMN kind text NOT NULL DEFAULT 'Page' CHECK(kind IN ('Page','Video','Slides')),
  ADD COLUMN minutes smallint CHECK(minutes BETWEEN 1 AND 600),
  -- The attached video, or the PDF whose pages are the slides.
  ADD COLUMN media_id uuid,
  -- Slides and questions in order. A question can carry `at`: seconds in a video, or a page of a PDF.
  ADD COLUMN steps jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(steps)='array');

-- How far a student is in one lesson of a course. It stays when the student moves to the next class.
CREATE TABLE campus.learning_lesson_states (
  school_id text NOT NULL, lesson_id uuid NOT NULL, student_id uuid NOT NULL,
  place text NOT NULL DEFAULT '' CHECK(length(place)<=40),
  -- The furthest point reached, as a percentage.
  seen smallint NOT NULL DEFAULT 0 CHECK(seen BETWEEN 0 AND 100),
  -- One entry for each question: {"choice": 1, "right": true, "tries": 2}.
  answers jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(answers)='object'),
  updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,lesson_id,student_id),
  FOREIGN KEY(school_id,lesson_id) REFERENCES campus.learning_lessons ON DELETE CASCADE,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students
);
CREATE INDEX lesson_states_by_student ON campus.learning_lesson_states(school_id,student_id);

ALTER TABLE campus.learning_course_sections ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.learning_course_sections FORCE ROW LEVEL SECURITY;
ALTER TABLE campus.learning_lesson_states ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.learning_lesson_states FORCE ROW LEVEL SECURITY;
CREATE POLICY learning_read ON campus.learning_course_sections FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.learning_staff()));
CREATE POLICY section_insert ON campus.learning_course_sections FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.authors_catalog(course_id));
CREATE POLICY section_delete ON campus.learning_course_sections FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.authors_catalog(course_id));
-- Staff open the cover of any course. Students and parents go through sees_file below.
CREATE POLICY course_cover ON campus.learning_files FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND EXISTS(SELECT FROM campus.learning_courses c WHERE c.school_id=learning_files.school_id AND c.cover_id=learning_files.id));
GRANT INSERT(required,due,by_section,in_order,category,outcomes,cover_id),
 UPDATE(required,due,by_section,in_order,category,outcomes,cover_id) ON campus.learning_courses TO campus_api;
GRANT SELECT,DELETE,INSERT(school_id,course_id,section_id) ON campus.learning_course_sections TO campus_api;
GRANT INSERT(kind,minutes,media_id,steps),UPDATE(kind,minutes,media_id,steps) ON campus.learning_lessons TO campus_api;

-- Every student a published course is for, with the section they are in now.
CREATE FUNCTION campus.course_audience(course uuid) RETURNS TABLE(student uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.student_id FROM campus.learning_courses c
 JOIN campus.annual_enrolments a ON a.school_id=c.school_id AND a.active AND a.grade BETWEEN c.first_grade AND c.last_grade
 WHERE c.school_id=campus.school_ctx() AND c.id=course AND (NOT c.by_section OR EXISTS(
  SELECT FROM campus.placements p JOIN campus.learning_course_sections x ON (x.school_id,x.section_id)=(p.school_id,p.section_id)
  WHERE (p.school_id,p.enrolment_id)=(a.school_id,a.id) AND x.course_id=c.id))
$$;
CREATE OR REPLACE FUNCTION campus.takes_course(student uuid, in_grade integer, course uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.learning_courses c WHERE c.school_id=campus.school_ctx() AND c.id=course AND c.published
  AND ((in_grade BETWEEN c.first_grade AND c.last_grade AND (NOT c.by_section OR EXISTS(
    SELECT FROM campus.annual_enrolments a JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
    JOIN campus.learning_course_sections x ON (x.school_id,x.section_id)=(p.school_id,p.section_id)
    WHERE a.school_id=c.school_id AND a.student_id=student AND a.active AND x.course_id=c.id)))
   OR EXISTS(SELECT FROM campus.learning_joins j WHERE (j.school_id,j.course_id,j.student_id)=(c.school_id,c.id,student))))
$$;
CREATE OR REPLACE FUNCTION campus.sees_file(file uuid) RETURNS boolean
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
 OR EXISTS(SELECT FROM campus.learning_courses c CROSS JOIN campus.family_children() k
  WHERE c.school_id=campus.school_ctx() AND c.cover_id=file AND campus.takes_course(k.id,k.grade,c.id))
$$;
CREATE OR REPLACE FUNCTION campus.clean_files() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 DELETE FROM campus.learning_files f WHERE f.school_id=campus.school_ctx() AND f.created<now()-interval '1 day'
  AND NOT EXISTS(SELECT FROM campus.learning_attachments a WHERE (a.school_id,a.file_id)=(f.school_id,f.id))
  AND NOT EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=f.school_id AND i.file_id=f.id)
  AND NOT EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=f.school_id AND i.cover_id=f.id)
  AND NOT EXISTS(SELECT FROM campus.learning_courses c WHERE c.school_id=f.school_id AND c.cover_id=f.id)
$$;

-- The published lessons of a course in reading order, with what the student has done.
CREATE FUNCTION campus.course_steps(student uuid, course uuid) RETURNS TABLE(lesson uuid, done boolean, locked boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH l AS (SELECT s.id,g.done,row_number() OVER (ORDER BY x.position,x.id,s.position,s.id) AS at
  FROM campus.course_progress(student,course) g JOIN campus.learning_lessons s ON s.school_id=campus.school_ctx() AND s.id=g.lesson
  JOIN campus.learning_units x ON (x.school_id,x.id)=(s.school_id,s.unit_id))
 SELECT l.id,l.done,NOT l.done AND c.in_order AND EXISTS(SELECT FROM l b WHERE b.at<l.at AND NOT b.done)
 FROM l JOIN campus.learning_courses c ON c.school_id=campus.school_ctx() AND c.id=course
$$;
-- A question keeps its answer and reason to itself until the student gets it right.
CREATE FUNCTION campus.asked_steps(steps jsonb, answers jsonb) RETURNS jsonb
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(CASE WHEN s.value->>'kind'<>'Question' THEN s.value
  WHEN (answers->(s.value->>'id')->>'right')::boolean THEN s.value||'{"done":true}'
  ELSE (s.value-'answer'-'why')||'{"done":false,"answer":null}' END ORDER BY s.ordinality),'[]')
 FROM jsonb_array_elements(steps) WITH ORDINALITY s
$$;
-- Why a lesson cannot be finished yet, or NULL when it can.
CREATE FUNCTION campus.lesson_gate(student uuid, lesson uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE
  WHEN EXISTS(SELECT FROM campus.course_steps(student,c.id) g WHERE g.lesson=s.id AND g.locked) THEN 'Locked'
  WHEN EXISTS(SELECT FROM jsonb_array_elements(s.steps) q WHERE q->>'kind'='Question'
   AND NOT coalesce((t.answers->(q->>'id')->>'right')::boolean,false)) THEN 'Questions'
  -- A linked video plays on another site, which may not report how far it got.
  WHEN c.required AND (s.media_id IS NOT NULL OR s.kind='Slides') AND coalesce(t.seen,0)<90 THEN 'Watch' END
 FROM campus.learning_lessons s JOIN campus.learning_units x ON (x.school_id,x.id)=(s.school_id,s.unit_id)
 JOIN campus.learning_courses c ON (c.school_id,c.id)=(x.school_id,x.course_id)
 LEFT JOIN campus.learning_lesson_states t ON (t.school_id,t.lesson_id,t.student_id)=(s.school_id,s.id,student)
 WHERE s.school_id=campus.school_ctx() AND s.id=lesson
$$;
-- The same reason, only for the student's own sign-in.
CREATE FUNCTION campus.finish_reason(student uuid, lesson uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT campus.lesson_gate(student,lesson) FROM campus.family_children() k
 JOIN campus.learning_lessons s ON (s.school_id,s.id)=(campus.school_ctx(),lesson) AND s.published
 JOIN campus.learning_units x ON (x.school_id,x.id)=(s.school_id,s.unit_id)
 WHERE k.id=student AND k.relationship IS NULL AND campus.takes_course(student,k.grade,x.course_id)
$$;
-- The course of a published lesson that the signed-in student may work on now.
CREATE FUNCTION campus.open_lesson(student uuid, lesson uuid) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT x.course_id FROM campus.family_children() k
 JOIN campus.learning_lessons s ON (s.school_id,s.id)=(campus.school_ctx(),lesson) AND s.published
 JOIN campus.learning_units x ON (x.school_id,x.id)=(s.school_id,s.unit_id) AND x.course_id IS NOT NULL
 WHERE k.id=student AND k.active AND k.relationship IS NULL AND campus.takes_course(student,k.grade,x.course_id)
  AND NOT EXISTS(SELECT FROM campus.course_steps(student,x.course_id) g WHERE g.lesson=s.id AND g.locked)
$$;
-- Opening the first lesson starts the course.
CREATE FUNCTION campus.keep_lesson_place(student uuid, lesson uuid, at_place text, percent integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE course uuid := campus.open_lesson(student,lesson);
BEGIN
 IF course IS NULL THEN RETURN false; END IF;
 INSERT INTO campus.learning_joins(school_id,course_id,student_id) VALUES(campus.school_ctx(),course,student) ON CONFLICT DO NOTHING;
 INSERT INTO campus.learning_lesson_states AS t(school_id,lesson_id,student_id,place,seen)
 VALUES(campus.school_ctx(),lesson,student,at_place,percent)
 ON CONFLICT(school_id,lesson_id,student_id) DO UPDATE SET seen=greatest(t.seen,excluded.seen),updated=now(),
  -- Opening the lesson again sends no place and must not lose the old one.
  place=CASE WHEN excluded.place='' THEN t.place ELSE excluded.place END;
 RETURN true;
END $$;
-- Marks one question inside a lesson. A right answer stays right.
CREATE FUNCTION campus.answer_step(student uuid, lesson uuid, step text, choice integer) RETURNS jsonb
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE course uuid := campus.open_lesson(student,lesson); q jsonb; old jsonb; correct boolean;
BEGIN
 SELECT s.value INTO q FROM campus.learning_lessons l,jsonb_array_elements(l.steps) s
 WHERE l.school_id=campus.school_ctx() AND l.id=lesson AND s.value->>'kind'='Question' AND s.value->>'id'=step;
 IF course IS NULL OR q IS NULL THEN RETURN NULL; END IF;
 INSERT INTO campus.learning_joins(school_id,course_id,student_id) VALUES(campus.school_ctx(),course,student) ON CONFLICT DO NOTHING;
 INSERT INTO campus.learning_lesson_states(school_id,lesson_id,student_id) VALUES(campus.school_ctx(),lesson,student) ON CONFLICT DO NOTHING;
 SELECT t.answers->step INTO old FROM campus.learning_lesson_states t
 WHERE (t.school_id,t.lesson_id,t.student_id)=(campus.school_ctx(),lesson,student) FOR UPDATE;
 correct := (q->>'answer')::int=choice;
 IF NOT coalesce((old->>'right')::boolean,false) THEN
  UPDATE campus.learning_lesson_states t SET updated=now(),answers=t.answers||jsonb_build_object(step,
   jsonb_build_object('choice',choice,'right',correct,'tries',coalesce((old->>'tries')::int,0)+1))
  WHERE (t.school_id,t.lesson_id,t.student_id)=(campus.school_ctx(),lesson,student);
 END IF;
 RETURN jsonb_build_object('right',correct)||
  CASE WHEN correct THEN jsonb_build_object('answer',choice,'why',q->'why') ELSE '{}' END;
END $$;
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
 IF done AND course IS NOT NULL AND campus.lesson_gate(student,lesson) IS NOT NULL THEN RETURN false; END IF;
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

CREATE FUNCTION campus.course_day(at timestamptz) RETURNS date LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT (at AT TIME ZONE 'Asia/Kolkata')::date $$;
CREATE OR REPLACE FUNCTION campus.learner_catalog(student uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (SELECT coalesce(jsonb_agg(jsonb_build_object('id',c.id,'title',c.title,'summary',c.summary,'lessons',n.lessons,'finished',n.finished,
   'required',c.required,'due',c.due,'inOrder',c.in_order,'category',c.category,'outcomes',c.outcomes,'cover',c.cover_id,
   'by',m.display_name,'minutes',n.minutes,'videos',n.videos,'slides',n.slides,'opened',o.opened,
   'test',jsonb_array_length(c.questions),'pass',c.pass,'joined',j.joined,'attempts',coalesce(j.attempts,0),'best',j.best,
   'late',c.due IS NOT NULL AND coalesce(campus.course_day(j.finished),campus.school_day())>c.due,
   'certificate',CASE WHEN j.finished IS NOT NULL THEN jsonb_build_object('code',j.code,'student',j.student_name,
     'course',j.course_title,'finished',j.finished) END) ORDER BY c.due NULLS LAST,j.joined IS NULL,lower(c.title),c.id),'[]')
  FROM campus.learning_courses c
  JOIN campus.memberships m ON (m.school_id,m.user_id)=(c.school_id,c.actor)
  LEFT JOIN campus.learning_joins j ON (j.school_id,j.course_id,j.student_id)=(c.school_id,c.id,student)
  CROSS JOIN LATERAL (SELECT count(*)::int AS lessons,count(*) FILTER(WHERE g.done)::int AS finished,
    coalesce(sum(s.minutes),0)::int AS minutes,count(*) FILTER(WHERE s.kind='Video')::int AS videos,
    count(*) FILTER(WHERE s.kind='Slides')::int AS slides
   FROM campus.course_progress(student,c.id) g JOIN campus.learning_lessons s ON (s.school_id,s.id)=(c.school_id,g.lesson)) n
  CROSS JOIN LATERAL (SELECT max(t.updated) AS opened FROM campus.learning_lesson_states t
   JOIN campus.course_progress(student,c.id) g ON g.lesson=t.lesson_id WHERE (t.school_id,t.student_id)=(c.school_id,student)) o
  WHERE c.school_id=campus.school_ctx() AND campus.takes_course(student,k.grade,c.id))
 FROM campus.family_children() k WHERE k.id=student
$$;
-- A locked lesson shows its title only.
CREATE OR REPLACE FUNCTION campus.learner_open_course(student uuid, course uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
  'units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons) ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'kind',s.kind,'minutes',s.minutes,'finished',g.done,'quiz',NULL,
      'locked',g.locked,'place',coalesce(t.place,''),'seen',coalesce(t.seen,0))||CASE WHEN g.locked
      THEN '{"body":"","link":"","files":[],"mediaId":null,"steps":[]}'::jsonb
      ELSE jsonb_build_object('body',s.body,'link',s.link,'files',campus.attached(s.id,NULL,NULL,NULL,NULL,NULL),
       'mediaId',s.media_id,'steps',campus.asked_steps(s.steps,coalesce(t.answers,'{}'))) END ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s JOIN campus.course_steps(student,course) g ON g.lesson=s.id
    LEFT JOIN campus.learning_lesson_states t ON (t.school_id,t.lesson_id,t.student_id)=(s.school_id,s.id,student)
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id)) n
   WHERE x.school_id=campus.school_ctx() AND x.course_id=course AND n.lessons IS NOT NULL),
  -- The final test opens after every lesson is finished.
  'questions',CASE WHEN EXISTS(SELECT FROM campus.course_progress(student,course) g WHERE NOT g.done)
    OR NOT EXISTS(SELECT FROM campus.course_progress(student,course)) THEN '[]'::jsonb ELSE
   (SELECT coalesce(jsonb_agg((q.value-'answer'-'why')||jsonb_build_object('at',q.ordinality-1,'answer',NULL::int) ORDER BY q.ordinality),'[]')
    FROM campus.learning_courses c,jsonb_array_elements(c.questions) WITH ORDINALITY q WHERE (c.school_id,c.id)=(campus.school_ctx(),course)) END)
 FROM campus.family_children() k WHERE k.id=student AND campus.takes_course(student,k.grade,course)
$$;

-- Who a course belongs to and how far each of them is: everyone it is for when it is mandatory, and
-- everyone who started when it is optional. Only the people who write the course see it.
CREATE FUNCTION campus.course_learners(course uuid) RETURNS TABLE(student uuid, name text, grade integer, section text, best integer, code text, completed timestamptz,
 finished integer, opened timestamptz, status text, late boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH c AS MATERIALIZED (SELECT * FROM campus.learning_courses c WHERE c.school_id=campus.school_ctx() AND c.id=course
   AND campus.authors_catalog(c.id)),
 lessons AS MATERIALIZED (SELECT s.id FROM c JOIN campus.learning_units x ON (x.school_id,x.course_id)=(c.school_id,c.id)
   JOIN campus.learning_lessons s ON (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published),
 who AS (SELECT a.student FROM c CROSS JOIN LATERAL campus.course_audience(c.id) a WHERE c.required AND c.published
   UNION SELECT j.student_id FROM c JOIN campus.learning_joins j ON (j.school_id,j.course_id)=(c.school_id,c.id)),
 done AS (SELECT e.student_id,count(DISTINCT p.lesson_id)::int AS n FROM lessons l
   JOIN campus.learning_progress p ON p.school_id=campus.school_ctx() AND p.lesson_id=l.id
   JOIN campus.annual_enrolments e ON (e.school_id,e.id)=(p.school_id,p.enrolment_id) GROUP BY e.student_id),
 last AS (SELECT t.student_id,max(t.updated) AS at FROM lessons l
   JOIN campus.learning_lesson_states t ON t.school_id=campus.school_ctx() AND t.lesson_id=l.id GROUP BY t.student_id)
 SELECT w.student,s.name,e.grade,e.section,j.best,j.code,j.finished,coalesce(d.n,0),coalesce(a.at,j.joined),
  CASE WHEN j.finished IS NOT NULL THEN 'Completed' WHEN j.joined IS NOT NULL THEN 'In progress' ELSE 'Not started' END,
  c.due IS NOT NULL AND coalesce(campus.course_day(j.finished),campus.school_day())>c.due
 FROM c CROSS JOIN who w LEFT JOIN campus.learning_joins j ON (j.school_id,j.course_id,j.student_id)=(c.school_id,c.id,w.student)
 JOIN campus.students s ON (s.school_id,s.id)=(c.school_id,w.student)
 LEFT JOIN LATERAL (SELECT a.grade,x.name AS section FROM campus.annual_enrolments a
  LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
  LEFT JOIN campus.sections x ON (x.school_id,x.id)=(p.school_id,p.section_id)
  WHERE (a.school_id,a.student_id)=(s.school_id,s.id) AND a.active LIMIT 1) e ON true
 LEFT JOIN done d ON d.student_id=w.student LEFT JOIN last a ON a.student_id=w.student
$$;

REVOKE ALL ON FUNCTION campus.course_audience(uuid),campus.course_steps(uuid,uuid),campus.asked_steps(jsonb,jsonb),
 campus.lesson_gate(uuid,uuid),campus.finish_reason(uuid,uuid),campus.open_lesson(uuid,uuid),campus.keep_lesson_place(uuid,uuid,text,integer),
 campus.answer_step(uuid,uuid,text,integer),campus.course_day(timestamptz),campus.course_learners(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.keep_lesson_place(uuid,uuid,text,integer),campus.answer_step(uuid,uuid,text,integer),
 campus.course_learners(uuid),campus.finish_reason(uuid,uuid) TO campus_api;
