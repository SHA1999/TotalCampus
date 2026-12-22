-- AI providers for each school, and quizzes that belong to a lesson.
-- The API keys are not here. They stay in the encrypted connector file on the server.
CREATE TABLE campus.ai_settings (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  provider text CHECK(provider IN ('Claude','ChatGPT','Gemini','Custom','Sample')),
  model text NOT NULL DEFAULT '' CHECK(length(model)<=120),
  daily_limit integer NOT NULL DEFAULT 100 CHECK(daily_limit BETWEEN 1 AND 5000),
  actor text NOT NULL, version integer NOT NULL DEFAULT 1,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
-- One row for each request. It never holds what was asked or answered.
CREATE TABLE campus.ai_runs (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  actor text NOT NULL, feature text NOT NULL CHECK(feature IN ('Quiz','Lesson','Class advice')),
  provider text NOT NULL, model text NOT NULL,
  status text NOT NULL DEFAULT 'Running' CHECK(status IN ('Running','Done','Failed')),
  tokens_in integer NOT NULL DEFAULT 0 CHECK(tokens_in>=0),
  tokens_out integer NOT NULL DEFAULT 0 CHECK(tokens_out>=0),
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX ai_runs_recent ON campus.ai_runs(school_id,created);
ALTER TABLE campus.ai_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.ai_settings FORCE ROW LEVEL SECURITY;
ALTER TABLE campus.ai_runs ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.ai_runs FORCE ROW LEVEL SECURITY;
CREATE POLICY staff_read ON campus.ai_settings FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND ((SELECT campus.learning_staff()) OR (SELECT campus.school_admin())));
CREATE POLICY admin_insert ON campus.ai_settings FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.school_admin() AND actor=campus.user_ctx());
CREATE POLICY admin_update ON campus.ai_settings FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.school_admin())
 WITH CHECK (school_id=campus.school_ctx() AND campus.school_admin() AND actor=campus.user_ctx());
CREATE POLICY admin_read ON campus.ai_runs FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.school_admin()));
GRANT SELECT ON campus.ai_settings,campus.ai_runs TO campus_api;
GRANT INSERT(school_id,provider,model,daily_limit,actor),UPDATE(provider,model,daily_limit,actor,version)
 ON campus.ai_settings TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON campus.ai_settings
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- Counts a request against the school's daily limit before anything is sent. Returns Started, or why not.
CREATE FUNCTION campus.start_ai(run uuid, purpose text, used_provider text, used_model text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE most integer;
BEGIN
 IF NOT campus.learning_staff() THEN RETURN 'Denied'; END IF;
 PERFORM pg_advisory_xact_lock(46,hashtext(campus.school_ctx()));
 IF EXISTS(SELECT FROM campus.ai_runs r WHERE (r.school_id,r.id)=(campus.school_ctx(),run)) THEN RETURN 'Repeat'; END IF;
 most:=coalesce((SELECT s.daily_limit FROM campus.ai_settings s WHERE s.school_id=campus.school_ctx()),100);
 IF (SELECT count(*) FROM campus.ai_runs r WHERE r.school_id=campus.school_ctx() AND r.status<>'Failed'
  AND r.created>=campus.school_day()::timestamp AT TIME ZONE 'Asia/Kolkata')>=most THEN RETURN 'Limit'; END IF;
 INSERT INTO campus.ai_runs(school_id,id,actor,feature,provider,model)
 VALUES(campus.school_ctx(),run,campus.user_ctx(),purpose,used_provider,used_model);
 RETURN 'Started';
END $$;
CREATE FUNCTION campus.finish_ai(run uuid, worked boolean, sent integer, received integer) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.ai_runs r SET status=CASE WHEN worked THEN 'Done' ELSE 'Failed' END,tokens_in=sent,tokens_out=received
 WHERE (r.school_id,r.id,r.actor)=(campus.school_ctx(),run,campus.user_ctx()) AND r.status='Running'
$$;

-- A lesson can have one quiz in each class. Handing it in finishes the lesson.
ALTER TABLE campus.learning_work ADD COLUMN lesson_id uuid,
  -- Shows the right answers as soon as a student hands in, instead of after the due date.
  ADD COLUMN reveal boolean NOT NULL DEFAULT false,
  ADD FOREIGN KEY(school_id,lesson_id) REFERENCES campus.learning_lessons,
  ADD CHECK(kind='Quiz' OR (lesson_id IS NULL AND NOT reveal));
CREATE UNIQUE INDEX one_quiz_per_lesson ON campus.learning_work(school_id,lesson_id,section_id) WHERE lesson_id IS NOT NULL;
GRANT INSERT(lesson_id,reveal),UPDATE(lesson_id,reveal) ON campus.learning_work TO campus_api;
-- Covers a quiz the student hands in and a timed one that runs out.
CREATE FUNCTION campus.finish_quiz_lesson() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.learning_progress(school_id,lesson_id,enrolment_id)
 SELECT w.school_id,w.lesson_id,NEW.enrolment_id FROM campus.learning_work w
 WHERE (w.school_id,w.id)=(NEW.school_id,NEW.work_id) AND w.lesson_id IS NOT NULL ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;
CREATE TRIGGER finish_quiz_lesson AFTER INSERT ON campus.learning_submissions
 FOR EACH ROW EXECUTE FUNCTION campus.finish_quiz_lesson();

-- What a student sees about the quiz of a lesson. Called only by the function below, after it checks the student.
CREATE FUNCTION campus.lesson_quiz(lesson uuid, section uuid, enrolment uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',w.id,'title',w.title,'due',w.due,'count',jsonb_array_length(w.questions),'maximum',w.maximum,
  'minutes',w.minutes,'submitted',a.submitted,'marks',a.marks,'closed',w.due<campus.school_day())
 FROM campus.learning_work w
 LEFT JOIN campus.learning_submissions a ON (a.school_id,a.work_id,a.enrolment_id)=(w.school_id,w.id,enrolment)
 WHERE w.school_id=campus.school_ctx() AND w.lesson_id=lesson AND w.section_id=section AND w.published
$$;
CREATE OR REPLACE FUNCTION campus.learner_course(student uuid, subject uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons)
    ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body,'link',s.link,
      'files',campus.attached(s.id,NULL,NULL,NULL,NULL,NULL),'finished',p.lesson_id IS NOT NULL,
      'quiz',campus.lesson_quiz(s.id,k."sectionId",k."enrolmentId"))
      ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s
    LEFT JOIN campus.learning_progress p ON (p.school_id,p.lesson_id,p.enrolment_id)=(s.school_id,s.id,k."enrolmentId")
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published) n
   WHERE (x.school_id,x.year,x.grade,x.subject_id)=(campus.school_ctx(),k.year,k.grade,subject) AND n.lessons IS NOT NULL))
 FROM campus.family_children() k WHERE k.id=student AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=subject)
$$;
-- The reason for an answer stays hidden for as long as the answer does.
CREATE OR REPLACE FUNCTION campus.learner_work(student uuid, work uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('id',w.id,'subjectId',u.id,'subject',u.name,'kind',w.kind,'title',w.title,'due',w.due,
  'maximum',w.maximum,'minutes',w.minutes,'submitted',a.submitted,'late',coalesce(a.late,false),'marks',a.marks,
  'instructions',w.instructions,'reveal',w.reveal,
  'lesson',(SELECT jsonb_build_object('id',s.id,'title',s.title) FROM campus.learning_lessons s
   WHERE (s.school_id,s.id)=(w.school_id,w.lesson_id) AND s.published),
  'files',campus.attached(NULL,w.id,NULL,NULL,NULL,NULL),
  'closed',w.kind='Quiz' AND w.due<campus.school_day(),
  'count',jsonb_array_length(w.questions),
  'attempt',CASE WHEN t.work_id IS NOT NULL AND a.work_id IS NULL THEN jsonb_build_object('answers',t.answers,
    'seconds',greatest(0,ceil(extract(epoch FROM t.ends-now()))::int)) END,
  'questions',CASE WHEN w.minutes IS NOT NULL AND t.work_id IS NULL AND a.work_id IS NULL THEN '[]'::jsonb ELSE
   (SELECT coalesce(jsonb_agg((q.value-'answer'-'why')||jsonb_build_object('at',q.ordinality-1,'answer',
     CASE WHEN a.work_id IS NOT NULL AND (w.reveal OR w.due<campus.school_day()) THEN q.value->'answer' END,'why',
     CASE WHEN a.work_id IS NOT NULL AND (w.reveal OR w.due<campus.school_day()) THEN q.value->'why' END)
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
CREATE OR REPLACE FUNCTION campus.learner_open_course(student uuid, course uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
  'units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons) ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body,'link',s.link,
      'files',campus.attached(s.id,NULL,NULL,NULL,NULL,NULL),'finished',g.done,'quiz',NULL) ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s JOIN campus.course_progress(student,course) g ON g.lesson=s.id
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id)) n
   WHERE x.school_id=campus.school_ctx() AND x.course_id=course AND n.lessons IS NOT NULL),
  -- The final test opens after every lesson is finished.
  'questions',CASE WHEN EXISTS(SELECT FROM campus.course_progress(student,course) g WHERE NOT g.done)
    OR NOT EXISTS(SELECT FROM campus.course_progress(student,course)) THEN '[]'::jsonb ELSE
   (SELECT coalesce(jsonb_agg((q.value-'answer'-'why')||jsonb_build_object('at',q.ordinality-1,'answer',NULL::int) ORDER BY q.ordinality),'[]')
    FROM campus.learning_courses c,jsonb_array_elements(c.questions) WITH ORDINALITY q WHERE (c.school_id,c.id)=(campus.school_ctx(),course)) END)
 FROM campus.family_children() k WHERE k.id=student AND campus.takes_course(student,k.grade,course)
$$;

REVOKE ALL ON FUNCTION campus.start_ai(uuid,text,text,text),campus.finish_ai(uuid,boolean,integer,integer),
 campus.finish_quiz_lesson(),campus.lesson_quiz(uuid,uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.start_ai(uuid,text,text,text),campus.finish_ai(uuid,boolean,integer,integer) TO campus_api;
