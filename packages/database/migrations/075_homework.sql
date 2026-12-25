-- Homework can go to school the next day. The teacher ticks who brought it, or asks for it in the app.
ALTER TABLE campus.learning_work ADD COLUMN hand_in text NOT NULL DEFAULT 'App' CHECK(hand_in IN ('School','App')),
 ADD CHECK(kind='Assignment' OR hand_in='App');
GRANT INSERT(hand_in),UPDATE(hand_in) ON campus.learning_work TO campus_api;
ALTER TABLE campus.learning_submissions
 ADD COLUMN handed_in_by text NOT NULL DEFAULT 'Student' CHECK(handed_in_by IN ('Student','Parent','School'));

-- Up to this class a parent may hand in homework and open the link of an online class. Null means never.
ALTER TABLE campus.school_profiles ADD COLUMN parents_help_to integer DEFAULT 5;
GRANT INSERT(parents_help_to),UPDATE(parents_help_to) ON campus.school_profiles TO campus_api;
-- Whether this sign-in may act for a child: the student always, a parent only in the lower classes.
CREATE FUNCTION campus.acts_for(relationship text, active boolean, grade integer) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT active AND CASE WHEN relationship IS NULL THEN true
  WHEN EXISTS(SELECT FROM campus.school_profiles p WHERE p.school_id=campus.school_ctx())
   THEN coalesce(grade<=(SELECT p.parents_help_to FROM campus.school_profiles p WHERE p.school_id=campus.school_ctx()),false)
  ELSE grade<=5 END
$$;
CREATE FUNCTION campus.helps_child() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.family_children() k
  WHERE k.relationship IS NOT NULL AND campus.acts_for(k.relationship,k.active,k.grade))
$$;
REVOKE ALL ON FUNCTION campus.acts_for(text,boolean,integer),campus.helps_child() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.helps_child() TO campus_api;
ALTER POLICY file_insert ON campus.learning_files WITH CHECK (school_id=campus.school_ctx()
 AND owner=campus.user_ctx() AND NOT ready
 AND (campus.learning_staff() OR campus.has_role(ARRAY['Student']) OR campus.helps_child()));

-- The teacher who marks a class ticks who brought the homework. A tick is an answer without words or files.
CREATE FUNCTION campus.checks_homework(work uuid, enrolment uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.marks_work(work) AND EXISTS(SELECT FROM campus.learning_work w
  JOIN campus.placements p ON (p.school_id,p.section_id)=(w.school_id,w.section_id)
  JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(p.school_id,p.enrolment_id)
  WHERE w.school_id=campus.school_ctx() AND w.id=work AND w.published AND w.hand_in='School'
   AND a.id=enrolment AND a.active)
$$;
REVOKE ALL ON FUNCTION campus.checks_homework(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.checks_homework(uuid,uuid) TO campus_api;
CREATE POLICY submission_tick ON campus.learning_submissions FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND handed_in_by='School' AND NOT late AND marks IS NULL
  AND campus.checks_homework(work_id,enrolment_id));
CREATE POLICY submission_untick ON campus.learning_submissions FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND handed_in_by='School' AND marks IS NULL AND campus.marks_work(work_id));
GRANT INSERT(school_id,work_id,enrolment_id,late,handed_in_by),DELETE ON campus.learning_submissions TO campus_api;

DROP FUNCTION campus.submit_work(uuid,uuid,text,text,jsonb,uuid[],integer);
CREATE FUNCTION campus.submit_work(student uuid, work uuid, answer text, address text, choices jsonb, papers uuid[], seen integer) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 child record; enrolment uuid; task campus.learning_work; old campus.learning_submissions; score integer; held uuid[];
BEGIN
 SELECT k.* INTO child FROM campus.family_children() k
 JOIN campus.learning_work w ON (w.school_id,w.section_id,w.id)=(campus.school_ctx(),k."sectionId",work)
 WHERE k.id=student AND k.active;
 IF NOT FOUND THEN RETURN 'Missing'; END IF;
 enrolment:=child."enrolmentId";
 SELECT * INTO task FROM campus.learning_work w WHERE (w.school_id,w.id)=(campus.school_ctx(),work) FOR SHARE;
 IF NOT FOUND OR NOT task.published THEN RETURN 'Missing'; END IF;
 -- A quiz shows what the student knows, so nobody answers it for them.
 IF child.relationship IS NOT NULL AND (task.kind='Quiz' OR NOT campus.acts_for(child.relationship,child.active,child.grade)) THEN
  RETURN 'Denied'; END IF;
 IF task.hand_in='School' THEN RETURN 'School'; END IF;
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
  -- Files are the ones this person uploaded, or are already part of this answer.
  IF cardinality(papers)>10 OR (SELECT count(DISTINCT f.id) FROM campus.learning_files f WHERE f.school_id=campus.school_ctx()
   AND f.id=ANY(papers) AND f.ready AND (f.owner=campus.user_ctx() OR f.id=ANY(held)))<>cardinality(papers) THEN RETURN 'Files'; END IF;
 END IF;
 IF coalesce(old.version,0)<>seen THEN RETURN 'Changed'; END IF;
 INSERT INTO campus.learning_submissions AS a(school_id,work_id,enrolment_id,body,link,answers,late,marks,handed_in_by)
 VALUES(campus.school_ctx(),work,enrolment,answer,address,choices,task.minutes IS NULL AND task.due<campus.school_day(),score,
  CASE WHEN child.relationship IS NULL THEN 'Student' ELSE 'Parent' END)
 ON CONFLICT(school_id,work_id,enrolment_id) DO UPDATE SET body=excluded.body,link=excluded.link,late=excluded.late,
  handed_in_by=excluded.handed_in_by,submitted=now(),version=a.version+1 WHERE a.version=seen;
 IF NOT FOUND THEN RETURN 'Changed'; END IF;
 DELETE FROM campus.learning_attachments a WHERE (a.school_id,a.work_id,a.enrolment_id)=(campus.school_ctx(),work,enrolment);
 INSERT INTO campus.learning_attachments(school_id,file_id,work_id,enrolment_id,position)
 SELECT campus.school_ctx(),p.id,work,enrolment,p.n FROM unnest(papers) WITH ORDINALITY p(id,n);
 RETURN 'Saved';
END $$;
REVOKE ALL ON FUNCTION campus.submit_work(uuid,uuid,text,text,jsonb,uuid[],integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.submit_work(uuid,uuid,text,text,jsonb,uuid[],integer) TO campus_api;

-- What a family reads about classwork. Every change must apply exactly once, or the migration stops.
DO $$
DECLARE r record; body text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('learner_record','c.active AND c.relationship IS NULL AS own','campus.acts_for(c.relationship,c.active,c.grade) AS own'),
  ('learner_record','''kind'',w.kind,','''kind'',w.kind,''handIn'',w.hand_in,'),
  ('learner_work','''kind'',w.kind,','''kind'',w.kind,''handIn'',w.hand_in,''answers'',CASE WHEN w.kind=''Quiz'' THEN k.active AND k.relationship IS NULL
   ELSE w.hand_in=''App'' AND campus.acts_for(k.relationship,k.active,k.grade) END,'),
  ('learner_work','''submitted'',a.submitted,''late'',a.late,','''submitted'',a.submitted,''by'',a.handed_in_by,''late'',a.late,')
 ) x(name,old,new) LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p WHERE p.pronamespace='campus'::regnamespace AND p.proname=r.name;
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN RAISE EXCEPTION 'Cannot update %',r.name; END IF;
  EXECUTE replace(body,r.old,r.new);
 END LOOP;
END $$;
