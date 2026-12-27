-- What the load tests found in the bus map, the family screens, quizzes and the worker. See docs/load-tests.md.

-- The same functions as before, in PL/pgSQL, which keeps the plan for as long as the connection lives.
-- In plain SQL they were planned at each call. See 094 for why `here` is a variable.
CREATE OR REPLACE FUNCTION campus.family_students()
 RETURNS TABLE(student_id uuid, relationship text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER ROWS 3
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN QUERY SELECT l.student_id,l.relationship FROM campus.portal_logins p
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
 JOIN campus.student_guardians l ON (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id)
 WHERE p.school_id=here AND p.login=campus.user_ctx() AND m.active AND 'Parent'=ANY(m.profiles)
  AND l.status='Verified'
 UNION ALL
 SELECT p.student_id,NULL FROM campus.portal_logins p
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
 WHERE p.school_id=here AND p.login=campus.user_ctx() AND m.active AND 'Student'=ANY(m.profiles)
  AND p.student_id IS NOT NULL;
END $$;

CREATE OR REPLACE FUNCTION campus.bus_state(route uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (SELECT jsonb_build_object(
  'today',campus.school_day(),'time',to_char(now() AT TIME ZONE 'Asia/Kolkata','HH24:MI'),
  'route',jsonb_build_object('id',g.id,'name',g.name,'place',g.place,'contact',g.contact,'phone',g.phone),
  'stops',g.stops,
  'school',campus.school_at(g.school_id,g.branch_id),
  'days',(SELECT to_jsonb(w.days) FROM campus.school_weeks w WHERE w.school_id=g.school_id),
  'holidays',(SELECT coalesce(jsonb_agg(h.day ORDER BY h.day),'[]') FROM campus.holidays h
    WHERE h.school_id=g.school_id AND h.day BETWEEN campus.school_day() AND campus.school_day()+60),
  'done',(SELECT coalesce(jsonb_agg(DISTINCT t.direction),'[]') FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NOT NULL
     AND (t.started AT TIME ZONE 'Asia/Kolkata')::date=campus.school_day()),
  'road',(SELECT jsonb_build_object('points',r.points,'legs',r.legs) FROM campus.bus_roads r JOIN campus.bus_trips t
     ON (t.school_id,t.route_id,t.direction)=(r.school_id,r.route_id,r.direction)
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND r.legs IS NOT NULL),
  'track',(SELECT jsonb_agg(jsonb_build_array(p.lat,p.lng,extract(epoch FROM p.seen)::bigint) ORDER BY p.seen)
    FROM campus.bus_tracks p JOIN campus.bus_trips t ON (t.school_id,t.id)=(p.school_id,p.trip_id)
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'),
  'trip',(SELECT jsonb_build_object('id',t.id,'direction',t.direction,'started',t.started,'stops',t.stops,'passed',t.passed,
     'lat',t.lat,'lng',t.lng,'heading',t.heading,'age',extract(epoch FROM now()-t.located)::int) FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'))
 FROM campus.service_groups g
 WHERE g.school_id=here AND g.id=route AND g.kind='Transport' AND g.active);
END $$;

CREATE OR REPLACE FUNCTION campus.family_bus(student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (SELECT campus.bus_state(v.group_id)||jsonb_build_object('stop',v.stop)
 FROM campus.family_children() c JOIN campus.service_members v ON v.school_id=here AND v.student_id=c.id
 WHERE c.id=student AND v.kind='Transport' AND v.ends IS NULL AND v.starts<=campus.school_day() LIMIT 1);
END $$;

CREATE OR REPLACE FUNCTION campus.work_bus(route uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (SELECT campus.bus_state(route)||jsonb_build_object('riders',(SELECT coalesce(jsonb_object_agg(r.stop,r.n),'{}')
   FROM (SELECT v.stop,count(*) AS n FROM campus.service_members v
    WHERE v.school_id=here AND v.group_id=route AND v.ends IS NULL GROUP BY v.stop) r))
 WHERE campus.service_reader() OR campus.drives(route));
END $$;

-- The bills of one child. The fees screen read the whole record of each child to get them.
CREATE FUNCTION campus.family_bills(student uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_variable
DECLARE here text := campus.school_ctx();
BEGIN
 IF NOT EXISTS(SELECT FROM campus.family_students() f WHERE f.student_id=student) THEN RETURN NULL; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.bill_id,'label',b.label,'issued',b.issued,'due',b.due,
      'amount',b.amount,'paid',b.paid,'conceded',b.conceded,'outstanding',b.outstanding,
      'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount) ORDER BY i.line)
        FROM campus.fee_bill_items i WHERE (i.school_id,i.bill_id)=(b.school_id,b.bill_id)),
      'payments',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',y.kind,'method',y.method,'reference',y.reference,
          'posted',y.posted,'amount',y.amount) ORDER BY y.posted,y.id),'[]')
        FROM campus.fee_payments y WHERE (y.school_id,y.bill_id)=(b.school_id,b.bill_id) AND y.reversal_entry IS NULL)
      ) ORDER BY b.due DESC,b.bill_id),'[]')
    FROM campus.fee_balances b WHERE b.school_id=here AND b.student_id=student AND NOT b.cancelled);
END $$;
REVOKE ALL ON FUNCTION campus.family_bills(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_bills(uuid) TO campus_api;

CREATE OR REPLACE FUNCTION campus.family_record(student uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (WITH child AS MATERIALIZED (
  SELECT c.*,here AS school,campus.school_day() AS today FROM campus.family_children() c WHERE c.id=student
 )
 SELECT jsonb_build_object(
  'attendance',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',m.day,'status',m.status) ORDER BY m.day DESC),'[]')
    FROM campus.attendance_marks m WHERE m.school_id=k.school AND m.enrolment_id=k."enrolmentId"),
  'leave',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',l.id,'from',l.from_day,'to',l.to_day,'reason',l.reason,
      'status',l.status,'version',l.version,'mine',l.requested_by=campus.user_ctx()) ORDER BY l.from_day DESC,l.created DESC),'[]')
    FROM campus.student_leave l WHERE l.school_id=k.school AND l.enrolment_id=k."enrolmentId"),
  'holidays',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',h.day,'name',h.name) ORDER BY h.day),'[]')
    FROM (SELECT * FROM campus.holidays WHERE school_id=k.school AND day>=k.today ORDER BY day LIMIT 20) h),
  'days',(SELECT to_jsonb(w.days) FROM campus.school_weeks w WHERE w.school_id=k.school),
  'lessons',(SELECT coalesce(jsonb_agg(jsonb_build_object('weekday',t.weekday,'period',t.period,
      'starts',to_char(p.starts,'HH24:MI'),'ends',to_char(p.ends,'HH24:MI'),'subject',u.name,
      'teacher',m.display_name,'room',r.name) ORDER BY t.weekday,t.period),'[]')
    FROM campus.timetable_lessons t JOIN campus.periods p ON (p.school_id,p.number)=(t.school_id,t.period)
    JOIN campus.subjects u ON (u.school_id,u.id)=(t.school_id,t.subject_id)
    LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(t.school_id,t.teacher)
    LEFT JOIN campus.rooms r ON (r.school_id,r.id)=(t.school_id,t.room_id)
    WHERE k.active AND t.school_id=k.school AND t.section_id=k."sectionId"),
  'papers',(SELECT coalesce(jsonb_agg(jsonb_build_object('exam',e.name,'subject',u.name,'held',p.held,
      'starts',to_char(p.starts,'HH24:MI'),'ends',to_char(p.ends,'HH24:MI'),'maximum',p.maximum) ORDER BY p.held,p.starts),'[]')
    FROM campus.exams e JOIN campus.exam_papers p ON (p.school_id,p.exam_id)=(e.school_id,e.id)
    JOIN campus.subjects u ON (u.school_id,u.id)=(p.school_id,p.subject_id)
    WHERE k.active AND NOT e.published AND e.school_id=k.school AND (e.year,e.grade)=(k.year,k.grade) AND p.held>=k.today),
  'reports',(SELECT coalesce(jsonb_agg(jsonb_build_object('examId',e.id,'exam',e.name,'year',e.year,'grade',e.grade,
      'issue',e.issue,'card',r.card) ORDER BY e.year DESC,e.created DESC),'[]')
    FROM campus.report_cards r JOIN campus.exams e ON (e.school_id,e.id,e.issue)=(r.school_id,r.exam_id,r.issue)
    JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(r.school_id,r.enrolment_id)
    WHERE r.school_id=k.school AND a.student_id=k.id AND e.published),
  'bills',campus.family_bills(k.id),
  'services',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',g.kind,'name',g.name,'place',g.place,'contact',g.contact,
      'phone',g.phone,'starts',v.starts,'stop',(SELECT s FROM jsonb_array_elements(g.stops) s WHERE s->>'name'=v.stop LIMIT 1))
      ORDER BY g.kind DESC),'[]')
    FROM campus.service_members v JOIN campus.service_groups g ON (g.school_id,g.id)=(v.school_id,v.group_id)
    WHERE v.school_id=k.school AND v.student_id=k.id AND v.ends IS NULL)
 ) FROM child k);
END $$;

CREATE OR REPLACE FUNCTION campus.learner_subjects(student uuid)
 RETURNS TABLE(id uuid, name text)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN QUERY SELECT u.id,u.name FROM campus.family_children() k JOIN campus.subjects u ON u.school_id=here
 WHERE k.id=student AND k."sectionId" IS NOT NULL AND (
  EXISTS(SELECT FROM campus.timetable_lessons t WHERE (t.school_id,t.section_id,t.subject_id)=(u.school_id,k."sectionId",u.id))
  OR EXISTS(SELECT FROM campus.learning_work w WHERE (w.school_id,w.section_id,w.subject_id)=(u.school_id,k."sectionId",u.id) AND w.published));
END $$;

CREATE OR REPLACE FUNCTION campus.learner_record(student uuid, monday date)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (WITH child AS MATERIALIZED (
  SELECT c.*,here AS school,campus.acts_for(c.relationship,c.active,c.grade) AS own FROM campus.family_children() c WHERE c.id=student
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
  'work',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',w.id,'subjectId',u.id,'subject',u.name,'kind',w.kind,'handIn',w.hand_in,'title',w.title,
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
 ) FROM child k);
END $$;

CREATE OR REPLACE FUNCTION campus.learner_course(student uuid, subject uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (SELECT jsonb_build_object('units',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',x.id,'title',x.title,'lessons',n.lessons)
    ORDER BY x.position,x.id),'[]')
   FROM campus.learning_units x CROSS JOIN LATERAL (
    SELECT jsonb_agg(jsonb_build_object('id',s.id,'title',s.title,'body',s.body,'link',s.link,
      'files',campus.attached(s.id,NULL,NULL,NULL,NULL,NULL),'finished',p.lesson_id IS NOT NULL,
      'quiz',campus.lesson_quiz(s.id,k."sectionId",k."enrolmentId"))
      ORDER BY s.position,s.id) AS lessons
    FROM campus.learning_lessons s
    LEFT JOIN campus.learning_progress p ON (p.school_id,p.lesson_id,p.enrolment_id)=(s.school_id,s.id,k."enrolmentId")
    WHERE (s.school_id,s.unit_id)=(x.school_id,x.id) AND s.published) n
   WHERE (x.school_id,x.year,x.grade,x.subject_id)=(here,k.year,k.grade,subject) AND n.lessons IS NOT NULL))
 FROM campus.family_children() k WHERE k.id=student AND EXISTS(SELECT FROM campus.learner_subjects(student) u WHERE u.id=subject));
END $$;

CREATE OR REPLACE FUNCTION campus.learner_work(student uuid, work uuid)
 RETURNS jsonb
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN (SELECT jsonb_build_object('id',w.id,'subjectId',u.id,'subject',u.name,'kind',w.kind,'handIn',w.hand_in,'answers',CASE WHEN w.kind='Quiz' THEN k.active AND k.relationship IS NULL
   ELSE w.hand_in='App' AND campus.acts_for(k.relationship,k.active,k.grade) END,'title',w.title,'due',w.due,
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
   'submitted',a.submitted,'by',a.handed_in_by,'late',a.late,'marks',a.marks,'feedback',a.feedback,'version',a.version) END)
 FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id)=(here,k."sectionId") AND w.published
 JOIN campus.subjects u ON (u.school_id,u.id)=(w.school_id,w.subject_id)
 LEFT JOIN campus.learning_submissions a ON (a.school_id,a.work_id,a.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
 LEFT JOIN campus.learning_attempts t ON (t.school_id,t.work_id,t.enrolment_id)=(w.school_id,w.id,k."enrolmentId")
 WHERE k.id=student AND w.id=work);
END $$;

CREATE OR REPLACE FUNCTION campus.notification_settings()
 RETURNS TABLE(event text, channel text, enabled boolean, subject text, body text, version integer, custom boolean)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN QUERY SELECT e,c,coalesce(t.enabled,c='Phone' OR (c='In-app' AND e NOT LIKE 'Bus %')),
  CASE WHEN c='Phone' THEN p.subject ELSE coalesce(t.subject,d.subject) END,
  CASE WHEN c='Phone' THEN p.body ELSE coalesce(t.body,d.body) END,
  coalesce(t.version,0),t.event IS NOT NULL AND c<>'Phone'
 FROM unnest(campus.notification_kinds()) WITH ORDINALITY k(e,i)
 CROSS JOIN unnest(campus.notification_channels()) WITH ORDINALITY h(c,j)
 CROSS JOIN LATERAL campus.default_template(e) d
 CROSS JOIN LATERAL campus.phone_template(e) p
 LEFT JOIN campus.notification_templates t ON (t.school_id,t.event,t.channel)=(here,e,c)
 ORDER BY i,j;
END $$;

CREATE OR REPLACE FUNCTION campus.message_route()
 RETURNS TABLE(channels text[], sms_provider text, code_template text, sms_limit integer, sms_used integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN QUERY SELECT coalesce(s.channels,ARRAY['WhatsApp','Email','SMS']),coalesce(s.sms_provider,'None'),coalesce(s.code_template,''),
  coalesce(s.sms_limit,1000),(
   SELECT coalesce(sum(x.parts),0)::integer FROM (
    SELECT m.parts FROM campus.lead_messages m WHERE m.school_id=here AND m.channel='SMS'
     AND m.status IN ('Sending','Sent','Delivered','Failed','Review') AND m.updated>=b.since
    UNION ALL
    SELECT campus.sms_parts(n.body) FROM campus.notifications n WHERE n.school_id=here AND n.channel='SMS'
     AND n.status IN ('Sending','Sent','Delivered','Failed','Review') AND n.updated>=b.since) x)
 FROM (SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS since) b
 LEFT JOIN campus.message_settings s ON s.school_id=here;
END $$;
