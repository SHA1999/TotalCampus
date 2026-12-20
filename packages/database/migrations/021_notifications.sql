-- Notifications to families on school events, and messages between families and staff.
-- Upstream references: Frappe Notification, Email Queue and SMS Settings; Moodle messaging and notification preferences.

CREATE FUNCTION campus.notification_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['Absence','Leave decision','Fee due','Payment receipt','Result published','Notice','Message'] $$;
CREATE FUNCTION campus.notification_channels() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['In-app','Email','SMS','WhatsApp'] $$;

-- The built-in wording. A school's own template replaces it for one event and channel.
CREATE FUNCTION campus.default_template(kind text, OUT subject text, OUT body text)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT s,b FROM (VALUES
  ('Absence','{student} was absent today',
   '{student} was marked absent on {date}. If you did not expect this, please contact the school.'),
  ('Leave decision','Leave {status} for {student}',
   'The leave request for {student} from {from} to {to} was {status}.'),
  ('Fee due','Fee due on {due} for {student}',
   '{bill} for {student} has {amount} outstanding, due on {due}.'),
  ('Payment receipt','Payment received for {student}',
   'We received {amount} by {method} towards {bill} for {student} on {date}.'),
  ('Result published','{exam} results for {student}',
   'The {exam} report card for {student} is ready in the portal.'),
  ('Notice','{title}','{body}'),
  ('Message','New message about {student}','{sender} wrote: {message}')
 ) d(e,s,b) WHERE e=kind
$$;

-- Replaces {name} with each fact. Unknown placeholders stay as written so staff can spot them.
CREATE FUNCTION campus.render_text(template text, facts jsonb) RETURNS text
LANGUAGE plpgsql IMMUTABLE SET search_path=pg_catalog AS $$
DECLARE k text; v text; result text := template;
BEGIN
 FOR k,v IN SELECT * FROM jsonb_each_text(facts) LOOP
  result := replace(result,'{'||k||'}',coalesce(v,''));
 END LOOP;
 RETURN result;
END $$;

CREATE TABLE campus.notification_templates (
  school_id text NOT NULL REFERENCES campus.schools,
  event text NOT NULL CHECK(event=ANY(campus.notification_kinds())),
  channel text NOT NULL CHECK(channel=ANY(campus.notification_channels())),
  enabled boolean NOT NULL,
  subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 120),
  body text NOT NULL CHECK(length(body) BETWEEN 3 AND 1000),
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  actor text NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,event,channel),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(channel<>'SMS' OR length(body)<=320)
);

-- Every event and channel with the wording and switch that apply in this school.
-- In-app alerts are on by default. Outside channels stay off until the school turns them on.
CREATE FUNCTION campus.notification_settings() RETURNS TABLE(event text, channel text, enabled boolean,
 subject text, body text, version integer, custom boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT e,c,coalesce(t.enabled,c='In-app'),coalesce(t.subject,d.subject),coalesce(t.body,d.body),
  coalesce(t.version,0),t.event IS NOT NULL
 FROM unnest(campus.notification_kinds()) WITH ORDINALITY k(e,i)
 CROSS JOIN unnest(campus.notification_channels()) WITH ORDINALITY h(c,j)
 CROSS JOIN LATERAL campus.default_template(e) d
 LEFT JOIN campus.notification_templates t ON (t.school_id,t.event,t.channel)=(campus.school_ctx(),e,c)
 ORDER BY i,j
$$;

-- Written in the same transaction as the change that caused it, then fanned out by the worker.
CREATE TABLE campus.notification_events (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL DEFAULT gen_random_uuid(),
  event text NOT NULL CHECK(event=ANY(campus.notification_kinds())),
  -- One event per cause, so retries and repeated saves never alert twice.
  source text NOT NULL,
  student_id uuid,
  facts jsonb NOT NULL DEFAULT '{}',
  due date NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  processed timestamptz, recipients integer,
  PRIMARY KEY(school_id,id), UNIQUE(school_id,event,source),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students
);
CREATE INDEX pending_notification_events ON campus.notification_events(school_id,due,created) WHERE processed IS NULL;

CREATE TABLE campus.notifications (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  event_id uuid NOT NULL, event text NOT NULL,
  student_id uuid NOT NULL, guardian_id uuid NOT NULL,
  -- The portal sign-in that receives an in-app alert.
  login text,
  channel text NOT NULL CHECK(channel=ANY(campus.notification_channels())),
  destination text NOT NULL DEFAULT '',
  subject text NOT NULL, body text NOT NULL,
  status text NOT NULL CHECK(status IN ('Delivered','Read','Queued','Sending','Sent','Review','Skipped','Blocked','Opted out')),
  detail text NOT NULL DEFAULT '', external_id text,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,event_id,student_id,guardian_id,channel),
  FOREIGN KEY(school_id,event_id) REFERENCES campus.notification_events,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians,
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships,
  CHECK((channel='In-app')=(login IS NOT NULL)),
  CHECK(channel<>'In-app' OR status IN ('Delivered','Read','Opted out'))
);
CREATE INDEX pending_notifications ON campus.notifications(school_id,created) WHERE status='Queued';
CREATE INDEX inbox_notifications ON campus.notifications(school_id,login,created DESC) WHERE login IS NOT NULL;

-- A guardian turns off one event on one channel.
CREATE TABLE campus.notification_optouts (
  school_id text NOT NULL, guardian_id uuid NOT NULL,
  event text NOT NULL CHECK(event=ANY(campus.notification_kinds())),
  channel text NOT NULL CHECK(channel=ANY(campus.notification_channels())),
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,guardian_id,event,channel),
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

-- One conversation about one student between one guardian and one member of staff, or the school office.
CREATE TABLE campus.family_threads (
  school_id text NOT NULL, id uuid NOT NULL,
  student_id uuid NOT NULL, guardian_id uuid NOT NULL,
  -- NULL means the school office: any student records manager can answer.
  staff text,
  subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 120),
  started_by text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  family_seen timestamptz, staff_seen timestamptz,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians,
  FOREIGN KEY(school_id,staff) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,started_by) REFERENCES campus.memberships
);
CREATE INDEX family_thread_staff ON campus.family_threads(school_id,staff,updated DESC);
CREATE INDEX family_thread_guardian ON campus.family_threads(school_id,guardian_id,updated DESC);
CREATE TABLE campus.family_messages (
  school_id text NOT NULL, id uuid NOT NULL, thread_id uuid NOT NULL,
  author text NOT NULL, from_family boolean NOT NULL,
  body text NOT NULL CHECK(length(btrim(body)) BETWEEN 1 AND 2000),
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,thread_id) REFERENCES campus.family_threads,
  FOREIGN KEY(school_id,author) REFERENCES campus.memberships
);
CREATE INDEX family_message_thread ON campus.family_messages(school_id,thread_id,created);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['notification_templates','notification_events','notifications','notification_optouts',
   'family_threads','family_messages'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
END $$;
-- Record managers edit templates and read the delivery log. Everything else goes through the functions below.
CREATE POLICY template_read ON campus.notification_templates FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));
CREATE POLICY template_insert ON campus.notification_templates FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx() AND (SELECT campus.student_records_manager()));
CREATE POLICY template_update ON campus.notification_templates FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()))
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx());
GRANT SELECT,INSERT(school_id,event,channel,enabled,subject,body,actor),
 UPDATE(enabled,subject,body,version,actor,updated) ON campus.notification_templates TO campus_api;
CREATE POLICY delivery_log ON campus.notifications FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));
GRANT SELECT ON campus.notifications TO campus_api;

-- The guardian behind this Parent sign-in, if any.
CREATE FUNCTION campus.family_guardian() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.guardian_id FROM campus.portal_logins p
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
 WHERE p.school_id=campus.school_ctx() AND p.login=campus.user_ctx() AND m.active AND 'Parent'=ANY(m.profiles)
  AND p.guardian_id IS NOT NULL
$$;

-- Students and verified guardians who should hear about an event, with the facts to fill templates.
CREATE FUNCTION campus.notification_audience(e campus.notification_events)
RETURNS TABLE(student_id uuid, guardian_id uuid, facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n campus.notices;
BEGIN
 IF e.event='Absence' THEN
  -- A teacher may correct the register before the alert goes out.
  IF NOT EXISTS(SELECT FROM campus.attendance_marks m WHERE m.school_id=e.school_id
     AND m.enrolment_id=(e.facts->>'enrolment')::uuid AND m.day=(e.facts->>'day')::date AND m.status='Absent') THEN
   RETURN;
  END IF;
 ELSIF e.event='Result published' THEN
  RETURN QUERY SELECT a.student_id,l.guardian_id,e.facts||jsonb_build_object('student',s.name)
   FROM campus.exams x
   JOIN campus.report_cards r ON (r.school_id,r.exam_id,r.issue)=(x.school_id,x.id,x.issue)
   JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(r.school_id,r.enrolment_id)
   JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
   JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(a.school_id,a.student_id) AND l.status='Verified'
   WHERE x.school_id=e.school_id AND x.id=(e.facts->>'examId')::uuid AND x.published
    AND x.issue=(e.facts->>'issue')::int;
  RETURN;
 ELSIF e.event='Notice' THEN
  SELECT * INTO n FROM campus.notices WHERE school_id=e.school_id AND id=(e.facts->>'noticeId')::uuid
   AND active AND audience IN ('Everyone','Families') AND campus.school_day() BETWEEN starts AND coalesce(ends,'infinity');
  IF NOT FOUND THEN RETURN; END IF;
  -- One alert per guardian, however many children they have in the school.
  RETURN QUERY SELECT DISTINCT ON (l.guardian_id) a.student_id,l.guardian_id,
    jsonb_build_object('title',n.title,'body',n.body,'student',s.name)
   FROM campus.annual_enrolments a
   JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
   JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(a.school_id,a.student_id) AND l.status='Verified'
   WHERE a.school_id=e.school_id AND a.active AND (n.grade IS NULL OR a.grade=n.grade)
   ORDER BY l.guardian_id,a.grade DESC,s.name;
  RETURN;
 END IF;
 RETURN QUERY SELECT l.student_id,l.guardian_id,e.facts FROM campus.student_guardians l
  WHERE l.school_id=e.school_id AND l.student_id=e.student_id AND l.status='Verified'
   AND (NOT e.facts ? 'guardian' OR l.guardian_id=(e.facts->>'guardian')::uuid);
END $$;

-- Turns ready events into one row per guardian and enabled channel. Opt-outs are logged, not sent.
CREATE FUNCTION campus.fan_out_notifications() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e campus.notification_events; total integer := 0; added integer;
BEGIN
 FOR e IN SELECT * FROM campus.notification_events WHERE school_id=campus.school_ctx() AND processed IS NULL
   AND due<=campus.school_day() ORDER BY created LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
  INSERT INTO campus.notifications(school_id,event_id,event,student_id,guardian_id,login,channel,destination,subject,body,status)
  SELECT e.school_id,e.id,e.event,a.student_id,a.guardian_id,
   CASE WHEN s.channel='In-app' THEN p.login END, s.channel,
   CASE s.channel WHEN 'Email' THEN g.email WHEN 'In-app' THEN '' ELSE g.phone END,
   left(campus.render_text(s.subject,a.facts),200),left(campus.render_text(s.body,a.facts),2000),
   CASE WHEN o.guardian_id IS NOT NULL THEN 'Opted out' WHEN s.channel='In-app' THEN 'Delivered' ELSE 'Queued' END
  FROM campus.notification_audience(e) a
  JOIN campus.guardians g ON (g.school_id,g.id)=(e.school_id,a.guardian_id)
  CROSS JOIN campus.notification_settings() s
  LEFT JOIN LATERAL (SELECT pl.login FROM campus.portal_logins pl
    JOIN campus.memberships m ON (m.school_id,m.user_id)=(pl.school_id,pl.login)
    WHERE pl.school_id=e.school_id AND pl.guardian_id=a.guardian_id AND m.active AND 'Parent'=ANY(m.profiles)) p ON true
  LEFT JOIN campus.notification_optouts o ON (o.school_id,o.guardian_id,o.event,o.channel)=(e.school_id,a.guardian_id,e.event,s.channel)
  WHERE s.event=e.event AND s.enabled
   AND CASE s.channel WHEN 'In-app' THEN p.login IS NOT NULL WHEN 'Email' THEN g.email<>'' ELSE g.phone<>'' END
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  UPDATE campus.notification_events SET processed=now(),recipients=added WHERE school_id=e.school_id AND id=e.id;
  total := total+added;
 END LOOP;
 RETURN total;
END $$;

-- Amounts are stored in paise.
CREATE FUNCTION campus.rupees(paise bigint) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT '₹'||CASE WHEN paise%100=0 THEN to_char(paise/100,'FM999,999,999,990') ELSE to_char(paise/100.0,'FM999,999,999,990.00') END $$;
CREATE FUNCTION campus.pretty_day(d date) RETURNS text LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT to_char(d,'FMDD Mon YYYY') $$;

-- Reminds families three days before a bill falls due, and on the day. Once per bill and due date each.
CREATE FUNCTION campus.queue_fee_reminders() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE added integer;
BEGIN
 INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
 SELECT b.school_id,'Fee due',b.bill_id||':'||b.due||':'||CASE WHEN b.due=campus.school_day() THEN 'day' ELSE 'soon' END,
  b.student_id,jsonb_build_object('student',s.name,'bill',b.label,'amount',campus.rupees(b.outstanding),'due',campus.pretty_day(b.due)),
  campus.school_day()
 FROM campus.fee_balances b JOIN campus.students s ON (s.school_id,s.id)=(b.school_id,b.student_id)
 WHERE b.school_id=campus.school_ctx() AND NOT b.cancelled AND b.outstanding>0
  AND b.due BETWEEN campus.school_day() AND campus.school_day()+3
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS added = ROW_COUNT;
 RETURN added;
END $$;

CREATE FUNCTION campus.notify_absence() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.status='Absent' AND NEW.day=campus.school_day() AND (TG_OP='INSERT' OR OLD.status<>'Absent') THEN
  INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
  SELECT NEW.school_id,'Absence',NEW.enrolment_id||':'||NEW.day,a.student_id,
   jsonb_build_object('student',s.name,'date',campus.pretty_day(NEW.day),'enrolment',NEW.enrolment_id,'day',NEW.day),NEW.day
  FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
  WHERE (a.school_id,a.id)=(NEW.school_id,NEW.enrolment_id)
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER notify_absence AFTER INSERT OR UPDATE OF status ON campus.attendance_marks
 FOR EACH ROW EXECUTE FUNCTION campus.notify_absence();

CREATE FUNCTION campus.notify_leave() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.status='Pending' AND NEW.status IN ('Approved','Rejected') THEN
  INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
  SELECT NEW.school_id,'Leave decision',NEW.id::text,a.student_id,
   jsonb_build_object('student',s.name,'from',campus.pretty_day(NEW.from_day),'to',campus.pretty_day(NEW.to_day),
    'status',lower(NEW.status),'reason',NEW.reason),campus.school_day()
  FROM campus.annual_enrolments a JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
  WHERE (a.school_id,a.id)=(NEW.school_id,NEW.enrolment_id)
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER notify_leave AFTER UPDATE OF status ON campus.student_leave
 FOR EACH ROW EXECUTE FUNCTION campus.notify_leave();

CREATE FUNCTION campus.notify_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.kind='Payment' THEN
  INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
  SELECT NEW.school_id,'Payment receipt',NEW.id::text,b.student_id,
   jsonb_build_object('student',s.name,'bill',b.label,'amount',campus.rupees(NEW.amount),'method',NEW.method,
    'reference',NEW.reference,'date',campus.pretty_day(NEW.posted)),campus.school_day()
  FROM campus.fee_bills b JOIN campus.students s ON (s.school_id,s.id)=(b.school_id,b.student_id)
  WHERE (b.school_id,b.id)=(NEW.school_id,NEW.bill_id)
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER notify_payment AFTER INSERT ON campus.fee_payments
 FOR EACH ROW EXECUTE FUNCTION campus.notify_payment();

CREATE FUNCTION campus.notify_results() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.published AND NOT OLD.published THEN
  INSERT INTO campus.notification_events(school_id,event,source,facts,due)
  VALUES(NEW.school_id,'Result published',NEW.id||':'||NEW.issue,
   jsonb_build_object('exam',NEW.name,'examId',NEW.id,'issue',NEW.issue),campus.school_day())
  ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER notify_results AFTER UPDATE OF published ON campus.exams
 FOR EACH ROW EXECUTE FUNCTION campus.notify_results();

-- A future notice waits for its first day. Moving that day before it goes out moves the alert too.
CREATE FUNCTION campus.notify_notice() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.active AND NEW.audience IN ('Everyone','Families') THEN
  INSERT INTO campus.notification_events(school_id,event,source,facts,due)
  VALUES(NEW.school_id,'Notice',NEW.id::text,jsonb_build_object('noticeId',NEW.id),greatest(NEW.starts,campus.school_day()))
  ON CONFLICT(school_id,event,source) DO UPDATE SET due=excluded.due
   WHERE campus.notification_events.processed IS NULL;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER notify_notice AFTER INSERT OR UPDATE ON campus.notices
 FOR EACH ROW EXECUTE FUNCTION campus.notify_notice();

-- The worker sends one queued message to the guardian's current, still-verified address.
CREATE FUNCTION campus.claim_notification() RETURNS TABLE(id uuid, channel text, destination text, subject text, body text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item campus.notifications;
BEGIN
 SELECT * INTO item FROM campus.notifications n WHERE n.school_id=campus.school_ctx() AND n.status='Queued'
  ORDER BY n.created LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 IF EXISTS(SELECT FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
    WHERE l.school_id=item.school_id AND l.student_id=item.student_id AND l.guardian_id=item.guardian_id AND l.status='Verified'
     AND CASE WHEN item.channel='Email' THEN g.email ELSE g.phone END=item.destination)
  AND NOT EXISTS(SELECT FROM campus.notification_optouts o WHERE (o.school_id,o.guardian_id,o.event,o.channel)=
    (item.school_id,item.guardian_id,item.event,item.channel))
  AND EXISTS(SELECT FROM campus.notification_settings() s WHERE s.event=item.event AND s.channel=item.channel AND s.enabled)
 THEN
  UPDATE campus.notifications n SET status='Sending',updated=now() WHERE n.school_id=item.school_id AND n.id=item.id;
  RETURN QUERY SELECT item.id,item.channel,item.destination,item.subject,item.body;
 ELSE
  UPDATE campus.notifications n SET status='Blocked',detail='The address, link, opt-out or template changed before sending.',
   updated=now() WHERE n.school_id=item.school_id AND n.id=item.id;
 END IF;
END $$;
-- No receipt and no note means the provider's answer was unclear: staff check it rather than resend blindly.
CREATE FUNCTION campus.finish_notification(item uuid, receipt text, note text) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.notifications SET external_id=receipt,updated=now(),
  status=CASE WHEN receipt IS NOT NULL THEN 'Sent' WHEN note IS NOT NULL THEN 'Skipped' ELSE 'Review' END,
  detail=coalesce(note,CASE WHEN receipt IS NULL THEN 'The provider did not confirm. Check before sending again.' ELSE '' END)
 WHERE school_id=campus.school_ctx() AND id=item AND status='Sending'
$$;

-- The portal inbox and preferences for this Parent sign-in.
CREATE FUNCTION campus.family_notifications() RETURNS TABLE(id uuid, event text, "studentId" uuid, student text,
 subject text, body text, read boolean, created timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n.id,n.event,n.student_id,s.name,n.subject,n.body,n.status='Read',n.created FROM campus.notifications n
 JOIN campus.students s ON (s.school_id,s.id)=(n.school_id,n.student_id)
 WHERE n.school_id=campus.school_ctx() AND n.login=campus.user_ctx() AND n.status IN ('Delivered','Read')
  AND n.guardian_id=campus.family_guardian()
 ORDER BY n.created DESC,n.id LIMIT 100
$$;
CREATE FUNCTION campus.read_family_notifications(items uuid[]) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE changed integer;
BEGIN
 UPDATE campus.notifications SET status='Read',updated=now() WHERE school_id=campus.school_ctx()
  AND login=campus.user_ctx() AND status='Delivered' AND (items IS NULL OR id=ANY(items));
 GET DIAGNOSTICS changed = ROW_COUNT;
 RETURN changed;
END $$;
CREATE FUNCTION campus.family_preferences() RETURNS TABLE(event text, channel text, offered boolean, enabled boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.event,s.channel,s.enabled,o.guardian_id IS NULL FROM campus.notification_settings() s
 CROSS JOIN (SELECT campus.family_guardian() AS g) me
 LEFT JOIN campus.notification_optouts o ON (o.school_id,o.guardian_id,o.event,o.channel)=(campus.school_ctx(),me.g,s.event,s.channel)
 WHERE me.g IS NOT NULL
$$;
CREATE FUNCTION campus.set_family_preference(kind text, via text, wanted boolean) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE me uuid := campus.family_guardian();
BEGIN
 IF me IS NULL OR NOT kind=ANY(campus.notification_kinds()) OR NOT via=ANY(campus.notification_channels()) THEN
  RETURN false;
 END IF;
 IF wanted THEN
  DELETE FROM campus.notification_optouts WHERE (school_id,guardian_id,event,channel)=(campus.school_ctx(),me,kind,via);
 ELSE
  INSERT INTO campus.notification_optouts(school_id,guardian_id,event,channel,actor)
  VALUES(campus.school_ctx(),me,kind,via,campus.user_ctx()) ON CONFLICT DO NOTHING;
 END IF;
 RETURN true;
END $$;

-- Staff who are not family and may write to this student's family: record managers, or a teacher of their section.
CREATE FUNCTION campus.staff_member() RETURNS boolean LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
  AND NOT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student']
  AND coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin','Education User'])
$$;
CREATE FUNCTION campus.teaches_student(who text, pupil uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.annual_enrolments a
  JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
  JOIN campus.timetable_lessons t ON (t.school_id,t.section_id)=(p.school_id,p.section_id)
  WHERE a.school_id=campus.school_ctx() AND a.student_id=pupil AND a.active AND t.teacher=who)
$$;
CREATE FUNCTION campus.messageable_students() RETURNS TABLE(id uuid, name text, grade integer, section text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,s.name,a.grade,c.name FROM campus.students s
 JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.id) AND a.active
 LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
 LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
 WHERE s.school_id=campus.school_ctx() AND campus.staff_member()
  AND ((SELECT campus.student_records_manager()) OR campus.teaches_student(campus.user_ctx(),s.id))
 ORDER BY a.grade,c.name,s.name,s.id
$$;
-- Verified guardians of a student this member of staff may write to.
CREATE FUNCTION campus.message_guardians(student uuid) RETURNS TABLE(id uuid, name text, relationship text, portal boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT g.id,g.name,l.relationship,EXISTS(SELECT FROM campus.portal_logins p WHERE (p.school_id,p.guardian_id)=(g.school_id,g.id))
 FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
 WHERE l.school_id=campus.school_ctx() AND l.student_id=student AND l.status='Verified'
  AND EXISTS(SELECT FROM campus.messageable_students() m WHERE m.id=student)
 ORDER BY g.name,g.id
$$;
-- Teachers a family may write to about a child: those who teach the child's section and can read messages.
CREATE FUNCTION campus.family_contacts(student uuid) RETURNS TABLE(login text, name text, subjects text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name,string_agg(DISTINCT u.name,', ' ORDER BY u.name)
 FROM campus.family_children() c
 JOIN campus.timetable_lessons t ON t.school_id=campus.school_ctx() AND t.section_id=c."sectionId"
 JOIN campus.subjects u ON (u.school_id,u.id)=(t.school_id,t.subject_id)
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(t.school_id,t.teacher)
 WHERE c.id=student AND c.active AND c.relationship IS NOT NULL AND m.active
  AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','ERP Admin','Education User']
 GROUP BY m.user_id,m.display_name ORDER BY m.display_name,m.user_id
$$;

-- 'family' for the thread's guardian, 'staff' for its teacher or a record manager, otherwise NULL.
CREATE FUNCTION campus.thread_side(t campus.family_threads) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE
  WHEN t.guardian_id=campus.family_guardian() AND EXISTS(SELECT FROM campus.family_students() f WHERE f.student_id=t.student_id)
   AND EXISTS(SELECT FROM campus.family_children() c WHERE c.id=t.student_id AND c.relationship IS NOT NULL) THEN 'family'
  WHEN campus.staff_member() AND (t.staff=campus.user_ctx() OR (SELECT campus.student_records_manager())) THEN 'staff'
 END
$$;
CREATE FUNCTION campus.message_threads() RETURNS TABLE(id uuid, "studentId" uuid, student text, "guardianId" uuid,
 guardian text, staff text, "staffName" text, subject text, updated timestamptz, unread boolean, last text, side text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT t.id,t.student_id,s.name,t.guardian_id,g.name,t.staff,coalesce(m.display_name,'School office'),t.subject,t.updated,
  EXISTS(SELECT FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(t.school_id,t.id)
   AND x.from_family<>(v.side='family') AND x.created>coalesce(CASE v.side WHEN 'family' THEN t.family_seen ELSE t.staff_seen END,'-infinity')),
  (SELECT left(x.body,140) FROM campus.family_messages x WHERE (x.school_id,x.thread_id)=(t.school_id,t.id) ORDER BY x.created DESC,x.id LIMIT 1),
  v.side
 FROM campus.family_threads t CROSS JOIN LATERAL (SELECT campus.thread_side(t) AS side) v
 JOIN campus.students s ON (s.school_id,s.id)=(t.school_id,t.student_id)
 JOIN campus.guardians g ON (g.school_id,g.id)=(t.school_id,t.guardian_id)
 LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(t.school_id,t.staff)
 WHERE t.school_id=campus.school_ctx() AND v.side IS NOT NULL
 ORDER BY t.updated DESC,t.id LIMIT 200
$$;
CREATE FUNCTION campus.thread_messages(thread uuid) RETURNS TABLE(id uuid, author text, "fromFamily" boolean,
 mine boolean, body text, created timestamptz)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT x.id,m.display_name,x.from_family,x.author=campus.user_ctx(),x.body,x.created
 FROM campus.family_threads t JOIN campus.family_messages x ON (x.school_id,x.thread_id)=(t.school_id,t.id)
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(x.school_id,x.author)
 WHERE t.school_id=campus.school_ctx() AND t.id=thread AND campus.thread_side(t) IS NOT NULL
 ORDER BY x.created,x.id
$$;
CREATE FUNCTION campus.see_thread(thread uuid) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.family_threads; side text;
BEGIN
 SELECT * INTO t FROM campus.family_threads WHERE school_id=campus.school_ctx() AND id=thread;
 IF NOT FOUND THEN RETURN false; END IF;
 side := campus.thread_side(t);
 IF side IS NULL THEN RETURN false; END IF;
 IF side='family' THEN UPDATE campus.family_threads SET family_seen=now() WHERE school_id=t.school_id AND id=t.id;
 ELSE UPDATE campus.family_threads SET staff_seen=now() WHERE school_id=t.school_id AND id=t.id; END IF;
 RETURN true;
END $$;

-- Adds a message. A repeat of the same message ID with the same text is a retry and does nothing.
-- Returns 'saved', 'retry', 'conflict' or 'denied'.
CREATE FUNCTION campus.post_family_message(thread uuid, message uuid, text_body text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.family_threads; side text; old campus.family_messages;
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
 IF side='family' THEN UPDATE campus.family_threads SET updated=now(),family_seen=now() WHERE school_id=t.school_id AND id=t.id;
 ELSE
  UPDATE campus.family_threads SET updated=now(),staff_seen=now() WHERE school_id=t.school_id AND id=t.id;
  INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
  SELECT t.school_id,'Message',message::text,t.student_id,
   jsonb_build_object('student',s.name,'sender',m.display_name,'message',left(text_body,200),'guardian',t.guardian_id,'thread',t.id),
   campus.school_day()
  FROM campus.students s, campus.memberships m
  WHERE (s.school_id,s.id)=(t.school_id,t.student_id) AND (m.school_id,m.user_id)=(t.school_id,campus.user_ctx());
 END IF;
 RETURN 'saved';
END $$;

-- Starts a conversation. A family writes to a teacher of the child or the school office. Staff write to a verified guardian.
CREATE FUNCTION campus.start_family_thread(thread uuid, student uuid, guardian uuid, teacher text, title text,
 message uuid, text_body text) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE me uuid := campus.family_guardian(); old campus.family_threads; target_guardian uuid; target_staff text;
BEGIN
 SELECT * INTO old FROM campus.family_threads WHERE school_id=campus.school_ctx() AND id=thread;
 IF FOUND THEN
  IF old.started_by=campus.user_ctx() AND old.student_id=student AND old.subject=title THEN
   RETURN campus.post_family_message(thread,message,text_body);
  END IF;
  RETURN 'conflict';
 END IF;
 IF me IS NOT NULL THEN
  IF NOT EXISTS(SELECT FROM campus.family_children() c WHERE c.id=student AND c.relationship IS NOT NULL) THEN RETURN 'denied'; END IF;
  IF teacher IS NOT NULL AND NOT EXISTS(SELECT FROM campus.family_contacts(student) f WHERE f.login=teacher) THEN RETURN 'denied'; END IF;
  target_guardian := me; target_staff := teacher;
 ELSIF campus.staff_member() THEN
  IF NOT EXISTS(SELECT FROM campus.message_guardians(student) g WHERE g.id=guardian) THEN RETURN 'denied'; END IF;
  target_guardian := guardian; target_staff := campus.user_ctx();
 ELSE
  RETURN 'denied';
 END IF;
 INSERT INTO campus.family_threads(school_id,id,student_id,guardian_id,staff,subject,started_by)
 VALUES(campus.school_ctx(),thread,student,target_guardian,target_staff,title,campus.user_ctx());
 RETURN campus.post_family_message(thread,message,text_body);
END $$;

REVOKE ALL ON FUNCTION campus.notification_kinds(),campus.notification_channels(),campus.default_template(text),
 campus.render_text(text,jsonb),campus.notification_settings(),campus.family_guardian(),
 campus.notification_audience(campus.notification_events),campus.fan_out_notifications(),campus.rupees(bigint),
 campus.pretty_day(date),campus.queue_fee_reminders(),campus.notify_absence(),campus.notify_leave(),campus.notify_payment(),
 campus.notify_results(),campus.notify_notice(),campus.claim_notification(),campus.finish_notification(uuid,text,text),
 campus.family_notifications(),campus.read_family_notifications(uuid[]),campus.family_preferences(),
 campus.set_family_preference(text,text,boolean),campus.staff_member(),campus.teaches_student(text,uuid),
 campus.messageable_students(),campus.message_guardians(uuid),campus.family_contacts(uuid),
 campus.thread_side(campus.family_threads),campus.message_threads(),campus.thread_messages(uuid),campus.see_thread(uuid),
 campus.post_family_message(uuid,uuid,text),campus.start_family_thread(uuid,uuid,uuid,text,text,uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.notification_kinds(),campus.notification_channels(),campus.notification_settings(),
 campus.family_notifications(),campus.read_family_notifications(uuid[]),campus.family_preferences(),
 campus.set_family_preference(text,text,boolean),campus.messageable_students(),campus.message_guardians(uuid),
 campus.family_contacts(uuid),campus.message_threads(),campus.thread_messages(uuid),campus.see_thread(uuid),
 campus.post_family_message(uuid,uuid,text),campus.start_family_thread(uuid,uuid,uuid,text,text,uuid,text) TO campus_api;
GRANT EXECUTE ON FUNCTION campus.fan_out_notifications(),campus.queue_fee_reminders(),campus.claim_notification(),
 campus.finish_notification(uuid,text,text) TO campus_worker;
