-- A message from a family to the school office or a teacher is a request that somebody has to resolve
-- within a school day. It stays in the conversation it was written in. Office requests also show in the CRM.
ALTER TABLE campus.family_threads
 -- No status means that only staff have written so far, so nothing is asked of the school.
 ADD COLUMN status text CHECK(status IN ('Open','Waiting','Resolved')),
 -- The colleague who handles a request to the school office. A teacher's conversation has its teacher.
 ADD COLUMN owner text,
 ADD COLUMN opened timestamptz,
 ADD COLUMN due timestamptz,
 ADD COLUMN resolved timestamptz,
 ADD COLUMN resolved_by text,
 -- When staff were told that the deadline is near, and that it has passed.
 ADD COLUMN warned timestamptz,
 ADD COLUMN escalated timestamptz,
 ADD COLUMN version integer NOT NULL DEFAULT 1,
 ADD FOREIGN KEY(school_id,owner) REFERENCES campus.memberships,
 ADD FOREIGN KEY(school_id,resolved_by) REFERENCES campus.memberships,
 ADD CHECK(coalesce(status='Open',false)=(due IS NOT NULL)),
 ADD CHECK(coalesce(status='Resolved',false)=(resolved IS NOT NULL)),
 ADD CHECK(owner IS NULL OR staff IS NULL);
CREATE INDEX open_requests ON campus.family_threads(school_id,due) WHERE status='Open';
CREATE INDEX request_status ON campus.family_threads(school_id,status,updated DESC) WHERE status IS NOT NULL;

-- When each member of staff last opened a conversation. One shared time hid new messages from a teacher
-- after an administrator had looked. The old time still counts for messages before this change.
CREATE TABLE campus.family_thread_reads (
 school_id text NOT NULL, thread_id uuid NOT NULL, login text NOT NULL,
 seen timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,thread_id,login),
 FOREIGN KEY(school_id,thread_id) REFERENCES campus.family_threads,
 FOREIGN KEY(school_id,login) REFERENCES campus.memberships
);
-- What staff write for each other, and what was done with the request. Families never see it.
CREATE TABLE campus.family_thread_notes (
 school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(), thread_id uuid NOT NULL,
 author text NOT NULL,
 kind text NOT NULL CHECK(kind IN ('Note','Event')),
 body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 2000),
 created timestamptz NOT NULL DEFAULT clock_timestamp(),
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,thread_id) REFERENCES campus.family_threads,
 FOREIGN KEY(school_id,author) REFERENCES campus.memberships
);
CREATE INDEX thread_notes ON campus.family_thread_notes(school_id,thread_id,created);
-- Only the functions below read or write these.
ALTER TABLE campus.family_thread_reads ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.family_thread_reads FORCE ROW LEVEL SECURITY;
ALTER TABLE campus.family_thread_notes ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.family_thread_notes FORCE ROW LEVEL SECURITY;

ALTER TABLE campus.crm_settings
 -- Who gets new requests to the office. Nobody means that the managers share them.
 ADD COLUMN support_owner text,
 ADD COLUMN support_days integer NOT NULL DEFAULT 1 CHECK(support_days BETWEEN 1 AND 5),
 ADD FOREIGN KEY(school_id,support_owner) REFERENCES campus.memberships;
GRANT SELECT(support_owner,support_days) ON campus.crm_settings TO campus_api;

ALTER TABLE campus.staff_alerts
 ADD COLUMN thread uuid,
 ADD FOREIGN KEY(school_id,thread) REFERENCES campus.family_threads;
ALTER TABLE campus.staff_alerts DROP CONSTRAINT staff_alerts_kind_check;
ALTER TABLE campus.staff_alerts ADD CONSTRAINT staff_alerts_kind_check
 CHECK(kind IN ('Assigned','Reply','Task','Overdue','Escalated','Visit','Repeat','Referral','Not delivered','Support'));

-- The same time after the given number of school days, so weekly offs and holidays never make a request late.
-- A message on a day off counts from the opening time of the next school day.
CREATE FUNCTION campus.request_due(target text, start timestamptz) RETURNS timestamptz
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 week integer[]; opens integer; days integer; t timestamp := start AT TIME ZONE 'Asia/Kolkata'; tries integer := 0;
BEGIN
 SELECT s.opens,s.support_days INTO opens,days FROM campus.crm_settings s WHERE s.school_id=target;
 SELECT w.days INTO week FROM campus.school_weeks w WHERE w.school_id=target;
 week := coalesce(week,'{1,2,3,4,5,6}');
 days := coalesce(days,1);
 IF NOT extract(isodow FROM t)::int=ANY(week)
   OR EXISTS(SELECT FROM campus.holidays h WHERE h.school_id=target AND h.day=t::date) THEN
  t := date_trunc('day',t)+make_interval(hours=>coalesce(opens,9));
  days := days+1;
 END IF;
 WHILE days>0 AND tries<400 LOOP
  tries := tries+1;
  t := t+interval '1 day';
  IF extract(isodow FROM t)::int=ANY(week)
    AND NOT EXISTS(SELECT FROM campus.holidays h WHERE h.school_id=target AND h.day=t::date) THEN
   days := days-1;
  END IF;
 END LOOP;
 RETURN t AT TIME ZONE 'Asia/Kolkata';
END $$;

-- Whether a colleague may handle a request about this student in the CRM. Managers see every request.
CREATE FUNCTION campus.handles_requests(target text, who text, pupil uuid, managers boolean) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships m WHERE m.school_id=target AND m.user_id=who AND m.active AND who<>'automation'
  AND coalesce(m.profiles,ARRAY[m.access_role]) && CASE WHEN managers THEN ARRAY['Admin','CRM Admin','CRM Manager']
   ELSE ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor'] END)
  AND (campus.works_at(target,who) IS NULL OR EXISTS(SELECT FROM campus.annual_enrolments a
   WHERE a.school_id=target AND a.student_id=pupil AND a.branch_id=ANY(campus.works_at(target,who))))
$$;
CREATE FUNCTION campus.request_managers(target text, pupil uuid) RETURNS SETOF text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id FROM campus.memberships m WHERE m.school_id=target AND m.active
  AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','CRM Admin','CRM Manager']
  AND campus.handles_requests(target,m.user_id,pupil,true)
$$;

-- Tells the person who handles the request, or every manager while nobody does. A teacher's conversation is
-- private, so when it is late only administrators hear about it. The same unread alert is not repeated.
CREATE FUNCTION campus.alert_request(t campus.family_threads, message text, late boolean) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 INSERT INTO campus.staff_alerts(school_id,login,kind,thread,body)
 SELECT t.school_id,p.login,'Support',t.id,left(message||': '||t.subject||' · '||s.name,300)
 FROM (
  SELECT coalesce(t.owner,t.staff) AS login
  UNION
  SELECT m FROM campus.request_managers(t.school_id,t.student_id) m
   WHERE t.staff IS NULL AND (late OR t.owner IS NULL)
  UNION
  SELECT m.user_id FROM campus.memberships m WHERE late AND t.staff IS NOT NULL AND m.school_id=t.school_id AND m.active
   AND 'Admin'=ANY(coalesce(m.profiles,ARRAY[m.access_role]))
 ) p
 JOIN campus.memberships m ON m.school_id=t.school_id AND m.user_id=p.login AND m.active AND m.user_id<>'automation'
  AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor']
 JOIN campus.students s ON (s.school_id,s.id)=(t.school_id,t.student_id)
 WHERE p.login IS DISTINCT FROM campus.user_ctx()
  AND NOT EXISTS(SELECT FROM campus.staff_alerts a WHERE a.school_id=t.school_id AND a.login=p.login AND a.thread=t.id
   AND a.read_at IS NULL AND a.body=left(message||': '||t.subject||' · '||s.name,300))
$$;

-- The CRM staff who handle office requests are on the school's side of the conversation too.
CREATE OR REPLACE FUNCTION campus.thread_side(t campus.family_threads) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE
  WHEN t.guardian_id=campus.family_guardian() AND EXISTS(SELECT FROM campus.family_students() f WHERE f.student_id=t.student_id)
   AND EXISTS(SELECT FROM campus.family_children() c WHERE c.id=t.student_id AND c.relationship IS NOT NULL) THEN 'family'
  WHEN campus.staff_member() AND campus.sees_student(t.student_id)
   AND (t.staff=campus.user_ctx() OR (SELECT campus.student_records_manager())) THEN 'staff'
  WHEN t.staff IS NULL AND t.status IS NOT NULL
   AND campus.handles_requests(t.school_id,campus.user_ctx(),t.student_id,t.owner IS DISTINCT FROM campus.user_ctx()) THEN 'staff'
 END
$$;

-- A message is new for staff until they open it or a colleague answers or resolves the request.
CREATE FUNCTION campus.thread_unread(t campus.family_threads, side text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(t.school_id,t.id)
  AND x.from_family<>(side='family') AND x.created>coalesce(CASE side WHEN 'family' THEN t.family_seen ELSE greatest(t.staff_seen,t.resolved,
   (SELECT r.seen FROM campus.family_thread_reads r WHERE (r.school_id,r.thread_id,r.login)=(t.school_id,t.id,campus.user_ctx())),
   (SELECT max(y.created) FROM campus.family_messages y WHERE (y.school_id,y.thread_id)=(t.school_id,t.id) AND NOT y.from_family)) END,'-infinity'))
$$;
DROP FUNCTION campus.message_threads();
-- Families see where their request stands, but not the school's own deadline.
CREATE FUNCTION campus.message_threads() RETURNS TABLE(id uuid, "studentId" uuid, student text, "guardianId" uuid,
 guardian text, staff text, "staffName" text, subject text, updated timestamptz, unread boolean, last text, side text,
 status text, answered boolean, due timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.id,t.student_id,s.name,t.guardian_id,g.name,t.staff,coalesce(m.display_name,'School office'),t.subject,t.updated,
  campus.thread_unread(t,v.side),
  (SELECT left(x.body,140) FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(t.school_id,t.id) ORDER BY x.created DESC,x.id LIMIT 1),
  v.side,t.status,
  EXISTS(SELECT FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(t.school_id,t.id) AND NOT x.from_family AND x.created>t.opened),
  CASE WHEN v.side='staff' THEN t.due END
 FROM campus.family_threads t CROSS JOIN LATERAL (SELECT campus.thread_side(t) AS side) v
 JOIN campus.students s ON (s.school_id,s.id)=(t.school_id,t.student_id)
 JOIN campus.guardians g ON (g.school_id,g.id)=(t.school_id,t.guardian_id)
 LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(t.school_id,t.staff)
 CROSS JOIN (SELECT campus.family_guardian() AS guardian,
   campus.staff_member() OR campus.has_role(ARRAY['CRM Admin','CRM Manager','CRM User','Counsellor']) AS staff) me
 WHERE t.school_id=campus.school_ctx() AND (me.staff OR t.guardian_id=me.guardian) AND v.side IS NOT NULL
 ORDER BY t.updated DESC,t.id LIMIT 200
$$;
CREATE OR REPLACE FUNCTION campus.see_thread(thread uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.family_threads; side text;
BEGIN
 SELECT * INTO t FROM campus.family_threads WHERE school_id=campus.school_ctx() AND id=thread;
 IF NOT FOUND THEN RETURN false; END IF;
 side := campus.thread_side(t);
 IF side IS NULL THEN RETURN false; END IF;
 IF side='family' THEN UPDATE campus.family_threads SET family_seen=now() WHERE school_id=t.school_id AND id=t.id;
 ELSE
  INSERT INTO campus.family_thread_reads(school_id,thread_id,login) VALUES(t.school_id,t.id,campus.user_ctx())
   ON CONFLICT(school_id,thread_id,login) DO UPDATE SET seen=now();
  UPDATE campus.staff_alerts SET read_at=now() WHERE school_id=t.school_id AND login=campus.user_ctx() AND staff_alerts.thread=t.id AND read_at IS NULL;
 END IF;
 RETURN true;
END $$;

-- A message from the family opens the request, or opens it again with a new deadline. While it is open the
-- deadline stays, however often the family writes. Within a week the same colleague gets it back.
CREATE OR REPLACE FUNCTION campus.post_family_message(thread uuid, message uuid, text_body text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.family_threads; side text; old campus.family_messages; keep text; first boolean;
BEGIN
 SELECT * INTO t FROM campus.family_threads WHERE school_id=campus.school_ctx() AND id=thread FOR UPDATE;
 IF NOT FOUND THEN RETURN 'denied'; END IF;
 side := campus.thread_side(t);
 IF side IS NULL THEN RETURN 'denied'; END IF;
 SELECT * INTO old FROM campus.family_messages WHERE school_id=t.school_id AND id=message;
 IF FOUND THEN
  RETURN CASE WHEN old.thread_id=t.id AND old.author=campus.user_ctx() AND old.body=text_body THEN 'retry' ELSE 'conflict' END;
 END IF;
 INSERT INTO campus.family_messages(school_id,id,thread_id,author,from_family,body)
 VALUES(t.school_id,message,t.id,campus.user_ctx(),side='family',text_body);
 IF side='family' THEN
  first := t.status IS NULL OR (t.status='Resolved' AND t.resolved<now()-interval '7 days');
  IF t.staff IS NULL THEN
   IF NOT first AND campus.handles_requests(t.school_id,t.owner,t.student_id,false) THEN keep := t.owner;
   ELSE
    SELECT s.support_owner INTO keep FROM campus.crm_settings s WHERE s.school_id=t.school_id
     AND campus.handles_requests(t.school_id,s.support_owner,t.student_id,false);
   END IF;
  END IF;
  UPDATE campus.family_threads x SET updated=now(),family_seen=now(),version=x.version+1,owner=keep,status='Open',
    opened=CASE WHEN t.status IN ('Open','Waiting') THEN x.opened ELSE now() END,
    due=CASE WHEN t.status='Open' THEN x.due ELSE campus.request_due(t.school_id,now()) END,
    warned=CASE WHEN t.status='Open' THEN x.warned END,escalated=CASE WHEN t.status='Open' THEN x.escalated END,
    resolved=NULL,resolved_by=NULL
   WHERE x.school_id=t.school_id AND x.id=t.id RETURNING x.* INTO t;
  PERFORM campus.alert_request(t,CASE WHEN first THEN 'New parent request' ELSE 'The family wrote again' END,false);
 ELSE
  INSERT INTO campus.family_thread_reads(school_id,thread_id,login) VALUES(t.school_id,t.id,campus.user_ctx())
   ON CONFLICT(school_id,thread_id,login) DO UPDATE SET seen=now();
  UPDATE campus.family_threads SET updated=now() WHERE school_id=t.school_id AND id=t.id;
  INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
  SELECT t.school_id,'Message',message::text,t.student_id,
   jsonb_build_object('student',s.name,'sender',m.display_name,'message',left(text_body,200),'guardian',t.guardian_id,'thread',t.id),
   campus.school_day()
  FROM campus.students s, campus.memberships m
  WHERE (s.school_id,s.id)=(t.school_id,t.student_id) AND (m.school_id,m.user_id)=(t.school_id,campus.user_ctx());
 END IF;
 RETURN 'saved';
END $$;

-- Hands over, sets aside, resolves or reopens a request, or adds a note for colleagues. `seen` is the version
-- on the person's screen, so nobody closes a request over a message they have not read.
-- Returns 'saved', 'denied', 'conflict', 'state' or 'person'.
CREATE FUNCTION campus.act_on_request(thread uuid, act text, seen integer, who text, note_id uuid, note text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.family_threads; old campus.family_thread_notes; wanted text; done text; me text := campus.user_ctx();
BEGIN
 SELECT * INTO t FROM campus.family_threads WHERE school_id=campus.school_ctx() AND id=thread FOR UPDATE;
 IF NOT FOUND OR campus.thread_side(t) IS DISTINCT FROM 'staff' THEN RETURN 'denied'; END IF;
 IF act='note' THEN
  SELECT * INTO old FROM campus.family_thread_notes WHERE school_id=t.school_id AND id=note_id;
  IF FOUND THEN RETURN CASE WHEN old.thread_id=t.id AND old.author=me AND old.body=note THEN 'saved' ELSE 'conflict' END; END IF;
  INSERT INTO campus.family_thread_notes(school_id,id,thread_id,author,kind,body) VALUES(t.school_id,note_id,t.id,me,'Note',note);
  RETURN 'saved';
 END IF;
 IF t.status IS NULL THEN RETURN 'state'; END IF;
 IF act='assign' THEN
  IF t.staff IS NOT NULL THEN RETURN 'state'; END IF;
  -- The answer to an earlier try may have been lost.
  IF t.owner IS NOT DISTINCT FROM who THEN RETURN 'saved'; END IF;
  IF t.version<>seen THEN RETURN 'conflict'; END IF;
  IF t.status='Resolved' THEN RETURN 'state'; END IF;
  IF who IS NULL AND NOT campus.handles_requests(t.school_id,me,t.student_id,true) THEN RETURN 'person'; END IF;
  IF who IS NOT NULL AND NOT campus.handles_requests(t.school_id,who,t.student_id,false) THEN RETURN 'person'; END IF;
  UPDATE campus.family_threads x SET owner=who,version=x.version+1 WHERE x.school_id=t.school_id AND x.id=t.id RETURNING x.* INTO t;
  done := CASE WHEN who IS NULL THEN 'Left it for any manager' WHEN who=me THEN 'Took this request'
   ELSE 'Handed over to '||(SELECT display_name FROM campus.memberships WHERE school_id=t.school_id AND user_id=who) END;
  IF who IS NOT NULL THEN PERFORM campus.alert_request(t,'Parent request for you',false); END IF;
 ELSE
  wanted := CASE act WHEN 'wait' THEN 'Waiting' WHEN 'resolve' THEN 'Resolved' WHEN 'reopen' THEN 'Open' END;
  IF wanted IS NULL THEN RETURN 'state'; END IF;
  IF t.status=wanted AND t.version=seen+1 THEN RETURN 'saved'; END IF;
  IF t.version<>seen THEN RETURN 'conflict'; END IF;
  IF t.status=wanted OR (act='wait' AND t.status<>'Open') OR (act='reopen' AND t.status<>'Resolved') THEN RETURN 'state'; END IF;
  UPDATE campus.family_threads x SET status=wanted,version=x.version+1,
    opened=CASE WHEN act='reopen' THEN now() ELSE x.opened END,
    due=CASE WHEN act='reopen' THEN campus.request_due(t.school_id,now()) END,
    resolved=CASE WHEN act='resolve' THEN now() END,resolved_by=CASE WHEN act='resolve' THEN me END,
    warned=NULL,escalated=NULL
   WHERE x.school_id=t.school_id AND x.id=t.id RETURNING x.* INTO t;
  done := CASE act WHEN 'wait' THEN 'Waiting for the family' WHEN 'resolve' THEN 'Marked as resolved' ELSE 'Opened again' END;
  IF act='resolve' THEN
   INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
   SELECT t.school_id,'Message','resolved:'||t.id||':'||t.version,t.student_id,
    jsonb_build_object('student',s.name,'sender',m.display_name,'message','Your request “'||t.subject||'” is resolved. Write again if you still need help.',
     'guardian',t.guardian_id,'thread',t.id),campus.school_day()
   FROM campus.students s, campus.memberships m
   WHERE (s.school_id,s.id)=(t.school_id,t.student_id) AND (m.school_id,m.user_id)=(t.school_id,me);
  END IF;
 END IF;
 INSERT INTO campus.family_thread_notes(school_id,thread_id,author,kind,body) VALUES(t.school_id,t.id,me,'Event',done);
 RETURN 'saved';
END $$;

CREATE FUNCTION campus.current_grade(target text, pupil uuid) RETURNS integer
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.grade::int FROM campus.annual_enrolments a WHERE a.school_id=target AND a.student_id=pupil ORDER BY a.active DESC,a.year DESC LIMIT 1
$$;
-- What staff see above a conversation. No row while the family has asked nothing.
CREATE FUNCTION campus.thread_request(thread uuid) RETURNS TABLE(status text, due timestamptz, owner text, "ownerName" text,
 opened timestamptz, resolved timestamptz, "resolvedBy" text, version integer, office boolean, manager boolean,
 subject text, student text, grade integer, guardian text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.status,t.due,t.owner,coalesce(o.display_name,w.display_name),t.opened,t.resolved,r.display_name,t.version,t.staff IS NULL,
  campus.handles_requests(t.school_id,campus.user_ctx(),t.student_id,true),t.subject,s.name,campus.current_grade(t.school_id,t.student_id),g.name
 FROM campus.family_threads t
 JOIN campus.students s ON (s.school_id,s.id)=(t.school_id,t.student_id)
 JOIN campus.guardians g ON (g.school_id,g.id)=(t.school_id,t.guardian_id)
 LEFT JOIN campus.memberships o ON (o.school_id,o.user_id)=(t.school_id,t.owner)
 LEFT JOIN campus.memberships w ON (w.school_id,w.user_id)=(t.school_id,t.staff)
 LEFT JOIN campus.memberships r ON (r.school_id,r.user_id)=(t.school_id,t.resolved_by)
 WHERE t.school_id=campus.school_ctx() AND t.id=thread AND t.status IS NOT NULL AND campus.thread_side(t)='staff'
$$;
CREATE FUNCTION campus.thread_notes(thread uuid) RETURNS TABLE(id uuid, author text, kind text, body text, created timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n.id,m.display_name,n.kind,n.body,n.created FROM campus.family_threads t
 JOIN campus.family_thread_notes n ON (n.school_id,n.thread_id)=(t.school_id,t.id)
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(n.school_id,n.author)
 WHERE t.school_id=campus.school_ctx() AND t.id=thread AND campus.thread_side(t)='staff' ORDER BY n.created,n.id
$$;
-- The colleagues who can take over a request.
CREATE FUNCTION campus.request_owners(thread uuid) RETURNS TABLE(login text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name FROM campus.family_threads t JOIN campus.memberships m ON m.school_id=t.school_id AND m.active
 WHERE t.school_id=campus.school_ctx() AND t.id=thread AND t.staff IS NULL AND campus.thread_side(t)='staff'
  AND campus.handles_requests(t.school_id,m.user_id,t.student_id,false) ORDER BY m.display_name,m.user_id
$$;

-- Whether an alert leads to the CRM or to the messages of a teacher.
CREATE FUNCTION campus.office_thread(thread uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS
$$ SELECT t.staff IS NULL FROM campus.family_threads t WHERE t.school_id=campus.school_ctx() AND t.id=thread $$;
CREATE FUNCTION campus.may_handle_requests(who text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships m WHERE m.school_id=campus.school_ctx() AND m.user_id=who AND m.active
  AND who<>'automation' AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor'])
$$;

-- Office requests this person may open in the CRM. "mine" is what they handle, and for a manager also what
-- nobody handles yet.
CREATE FUNCTION campus.visible_requests(mine boolean, wanted text[]) RETURNS SETOF campus.family_threads
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH me AS MATERIALIZED (SELECT campus.user_ctx() AS login,campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager']) AS manager,
  campus.has_role(ARRAY['CRM User','Counsellor']) AS agent,campus.my_branches() AS branches,campus.family_guardian() AS guardian)
 SELECT t.* FROM campus.family_threads t, me
 WHERE t.school_id=campus.school_ctx() AND t.staff IS NULL AND t.status=ANY(wanted)
  AND t.guardian_id IS DISTINCT FROM me.guardian
  AND (me.manager OR (me.agent AND t.owner=me.login))
  AND (NOT mine OR t.owner=me.login OR (t.owner IS NULL AND me.manager))
  AND (me.branches IS NULL OR t.student_id IN (SELECT campus.my_students()))
$$;
CREATE FUNCTION campus.support_counts(mine boolean) RETURNS TABLE(open integer, overdue integer, today integer, waiting integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT count(*) FILTER(WHERE status='Open')::int,count(*) FILTER(WHERE due<=now())::int,
  count(*) FILTER(WHERE due>now() AND (due AT TIME ZONE 'Asia/Kolkata')::date=campus.school_day())::int,
  count(*) FILTER(WHERE status='Waiting')::int FROM campus.visible_requests(mine,ARRAY['Open','Waiting'])
$$;
CREATE FUNCTION campus.support_requests(tab text, words text, mine boolean, size integer, skip integer)
RETURNS TABLE(id uuid, subject text, student text, grade integer, guardian text, status text, owner text, "ownerName" text,
 due timestamptz, resolved timestamptz, updated timestamptz, unread boolean, last text, total integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.id,p.subject,p.student,campus.current_grade(p.school_id,p.student_id),p.guardian,p.status,p.owner,o.display_name,
  p.due,p.resolved,p.updated,campus.thread_unread(p.thread,'staff'),
  (SELECT left(x.body,140) FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(p.school_id,p.id) ORDER BY x.created DESC,x.id LIMIT 1),p.total
 FROM (SELECT t AS thread,t.*,s.name AS student,g.name AS guardian,count(*) OVER()::int AS total
   FROM campus.visible_requests(mine,CASE tab WHEN 'Waiting' THEN ARRAY['Waiting'] WHEN 'Resolved' THEN ARRAY['Resolved'] ELSE ARRAY['Open'] END) t
   JOIN campus.students s ON (s.school_id,s.id)=(t.school_id,t.student_id)
   JOIN campus.guardians g ON (g.school_id,g.id)=(t.school_id,t.guardian_id)
   WHERE (tab<>'Overdue' OR t.due<=now())
    AND (words='' OR strpos(lower(concat_ws(' ',t.subject,s.name,g.name)),lower(words))>0)
   ORDER BY t.due,coalesce(t.resolved,t.updated) DESC,t.id LIMIT size OFFSET skip) p
 LEFT JOIN campus.memberships o ON (o.school_id,o.user_id)=(p.school_id,p.owner)
 ORDER BY p.due,coalesce(p.resolved,p.updated) DESC,p.id
$$;

-- Run by the worker. Says once that a deadline is two hours away, and once that it has passed.
CREATE FUNCTION campus.chase_requests(target text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.family_threads; n integer := 0; late boolean;
BEGIN
 FOR t IN SELECT * FROM campus.family_threads WHERE school_id=target AND status='Open'
   AND ((due<=now() AND escalated IS NULL) OR (due>now() AND due<=now()+interval '2 hours' AND warned IS NULL))
   ORDER BY due LIMIT 100 FOR UPDATE SKIP LOCKED
 LOOP
  n := n+1;
  late := t.due<=now();
  UPDATE campus.family_threads SET warned=coalesce(warned,now()),escalated=CASE WHEN late THEN now() END
   WHERE school_id=t.school_id AND id=t.id;
  PERFORM campus.alert_request(t,CASE WHEN late THEN 'Parent request overdue' ELSE 'Parent request due within 2 hours' END,late);
 END LOOP;
 RETURN n;
END $$;

REVOKE ALL ON FUNCTION campus.request_due(text,timestamptz),campus.handles_requests(text,text,uuid,boolean),
 campus.request_managers(text,uuid),campus.alert_request(campus.family_threads,text,boolean),campus.message_threads(),
 campus.thread_unread(campus.family_threads,text),campus.act_on_request(uuid,text,integer,text,uuid,text),
 campus.thread_request(uuid),campus.current_grade(text,uuid),campus.thread_notes(uuid),campus.request_owners(uuid),campus.office_thread(uuid),campus.may_handle_requests(text),
 campus.visible_requests(boolean,text[]),campus.support_counts(boolean),
 campus.support_requests(text,text,boolean,integer,integer),campus.chase_requests(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.message_threads(),campus.act_on_request(uuid,text,integer,text,uuid,text),
 campus.thread_request(uuid),campus.thread_notes(uuid),campus.request_owners(uuid),campus.office_thread(uuid),campus.may_handle_requests(text),
 campus.support_counts(boolean),campus.support_requests(text,text,boolean,integer,integer) TO campus_api;
GRANT EXECUTE ON FUNCTION campus.chase_requests(text) TO campus_worker;

-- Conversations from before this change: where the family wrote last, somebody still has to answer.
UPDATE campus.family_threads t SET
  status=CASE WHEN l.from_family THEN 'Open' ELSE 'Resolved' END,opened=now(),
  due=CASE WHEN l.from_family THEN campus.request_due(t.school_id,now()) END,
  resolved=CASE WHEN l.from_family THEN NULL ELSE t.updated END
 FROM (SELECT DISTINCT ON (school_id,thread_id) school_id,thread_id,from_family FROM campus.family_messages
   ORDER BY school_id,thread_id,created DESC,id) l
 WHERE (l.school_id,l.thread_id)=(t.school_id,t.id)
  AND EXISTS(SELECT FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(t.school_id,t.id) AND x.from_family);
