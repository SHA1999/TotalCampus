-- Alerts on a parent's phone, also while the app is closed, and two alerts about the school bus.

CREATE OR REPLACE FUNCTION campus.notification_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['Absence','Leave decision','Fee due','Payment receipt','Result published','Notice','Message','Bus near','Bus arrived'] $$;
CREATE OR REPLACE FUNCTION campus.notification_channels() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['In-app','Phone','Email','SMS','WhatsApp'] $$;

CREATE OR REPLACE FUNCTION campus.default_template(kind text, OUT subject text, OUT body text)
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
  ('Message','New message about {student}','{sender} wrote: {message}'),
  ('Bus near','The bus is {when}','{route} is {when}. The stop of {student} is {stop}.'),
  ('Bus arrived','The bus reached school','{route} reached school at {time}. {student} has a place on this bus.')
 ) d(e,s,b) WHERE e=kind
$$;
-- What a phone shows. Anyone can read a locked screen, so this wording is the same in every school and
-- holds a first name at most: no marks, no amounts, no message text and no bus stop.
CREATE FUNCTION campus.phone_template(kind text, OUT subject text, OUT body text)
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT s,'{school}' FROM (VALUES
  ('Absence','{first} was absent today'),
  ('Leave decision','Leave {status} for {first}'),
  ('Fee due','A school fee is due soon'),
  ('Payment receipt','Payment received'),
  ('Result published','New report card for {first}'),
  ('Notice','{title}'),
  ('Message','New message about {first}'),
  ('Bus near','The bus is {when}'),
  ('Bus arrived','The bus reached school')
 ) d(e,s) WHERE e=kind
$$;
REVOKE ALL ON FUNCTION campus.phone_template(text) FROM PUBLIC;

-- As before. Phone alerts start turned on. Bus alerts would fill the list in the app, so there they start turned off.
CREATE OR REPLACE FUNCTION campus.notification_settings() RETURNS TABLE(event text, channel text, enabled boolean,
 subject text, body text, version integer, custom boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT e,c,coalesce(t.enabled,c='Phone' OR (c='In-app' AND e NOT LIKE 'Bus %')),
  CASE WHEN c='Phone' THEN p.subject ELSE coalesce(t.subject,d.subject) END,
  CASE WHEN c='Phone' THEN p.body ELSE coalesce(t.body,d.body) END,
  coalesce(t.version,0),t.event IS NOT NULL AND c<>'Phone'
 FROM unnest(campus.notification_kinds()) WITH ORDINALITY k(e,i)
 CROSS JOIN unnest(campus.notification_channels()) WITH ORDINALITY h(c,j)
 CROSS JOIN LATERAL campus.default_template(e) d
 CROSS JOIN LATERAL campus.phone_template(e) p
 LEFT JOIN campus.notification_templates t ON (t.school_id,t.event,t.channel)=(campus.school_ctx(),e,c)
 ORDER BY i,j
$$;

-- The phones that asked for alerts. Each belongs to one sign-in of the app and goes when that ends.
CREATE TABLE campus.phones (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  login text NOT NULL, session_id uuid NOT NULL,
  platform text NOT NULL CHECK(platform IN ('ios','android')),
  -- Where Google or Apple delivers to this phone.
  address text NOT NULL CHECK(length(address) BETWEEN 20 AND 4096),
  created timestamptz NOT NULL DEFAULT now(), seen timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,session_id) REFERENCES campus.sessions ON DELETE CASCADE
);
CREATE UNIQUE INDEX one_phone ON campus.phones(school_id,md5(address));
CREATE INDEX phones_of ON campus.phones(school_id,login);
CREATE INDEX phones_session ON campus.phones(school_id,session_id);
ALTER TABLE campus.phones ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.phones FORCE ROW LEVEL SECURITY;

CREATE FUNCTION campus.save_phone(session uuid, via text, destination text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.family_guardian() IS NULL OR NOT EXISTS(SELECT FROM campus.sessions s WHERE s.school_id=campus.school_ctx()
   AND s.id=session AND s.login=campus.user_ctx() AND s.ended IS NULL) THEN RETURN false; END IF;
 -- Someone else may have signed in on this phone before. The newest sign-in has it.
 INSERT INTO campus.phones AS p(school_id,login,session_id,platform,address)
 VALUES(campus.school_ctx(),campus.user_ctx(),session,via,destination)
 ON CONFLICT(school_id,md5(address)) DO UPDATE SET login=excluded.login,session_id=excluded.session_id,
  platform=excluded.platform,seen=now();
 -- A phone that got a new address, and more phones than one person has, leave old rows behind.
 DELETE FROM campus.phones p WHERE p.school_id=campus.school_ctx() AND p.login=campus.user_ctx() AND p.address<>destination
  AND (p.session_id=session OR p.id NOT IN (SELECT x.id FROM campus.phones x WHERE x.school_id=campus.school_ctx()
    AND x.login=campus.user_ctx() ORDER BY x.seen DESC,x.id LIMIT 10));
 RETURN true;
END $$;
REVOKE ALL ON FUNCTION campus.save_phone(uuid,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.save_phone(uuid,text,text) TO campus_api;
CREATE FUNCTION campus.forget_phones() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 DELETE FROM campus.phones WHERE school_id=NEW.school_id AND session_id=NEW.id;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.forget_phones() FROM PUBLIC;
CREATE TRIGGER forget_phones AFTER UPDATE OF ended ON campus.sessions
 FOR EACH ROW WHEN (OLD.ended IS NULL AND NEW.ended IS NOT NULL) EXECUTE FUNCTION campus.forget_phones();

-- A phone alert names the sign-in it is for, as an in-app alert does. The phones are looked up when it is sent.
ALTER TABLE campus.notifications ADD COLUMN tries smallint NOT NULL DEFAULT 0;
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.notifications'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%login IS NOT NULL%';
 EXECUTE format('ALTER TABLE campus.notifications DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.notifications ADD CONSTRAINT notification_login CHECK((channel IN ('In-app','Phone'))=(login IS NOT NULL));
DROP INDEX campus.pending_notifications;
CREATE INDEX pending_notifications ON campus.notifications(school_id,created) WHERE status='Queued' AND channel<>'Phone';
CREATE INDEX pending_phone_alerts ON campus.notifications(school_id,created) WHERE status IN ('Queued','Sending') AND channel='Phone';
CREATE INDEX phone_alerts_of ON campus.notifications(school_id,guardian_id,created) WHERE channel='Phone';

-- The driver's phone says that the bus is near a stop, or at the school. Each is said once in a trip.
CREATE FUNCTION campus.raise_bus_alert(trip uuid, place text, minutes integer) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE t campus.bus_trips; route text;
BEGIN
 IF NOT campus.on_trip(trip) THEN RETURN; END IF;
 SELECT * INTO t FROM campus.bus_trips b WHERE b.school_id=campus.school_ctx() AND b.id=trip;
 SELECT g.name INTO route FROM campus.service_groups g WHERE (g.school_id,g.id)=(t.school_id,t.route_id);
 -- No place means the school.
 INSERT INTO campus.notification_events(school_id,event,source,facts,due)
 VALUES(t.school_id,CASE WHEN place IS NULL THEN 'Bus arrived' ELSE 'Bus near' END,trip||':'||coalesce(place,''),
  jsonb_build_object('trip',trip,'route',route)||CASE WHEN place IS NULL
   THEN jsonb_build_object('time',to_char(now() AT TIME ZONE 'Asia/Kolkata','HH24:MI'))
   ELSE jsonb_build_object('stop',place,'when',CASE WHEN minutes=0 THEN 'at your stop'
    WHEN minutes=1 THEN 'about 1 minute away' ELSE 'about '||minutes||' minutes away' END) END,campus.school_day())
 ON CONFLICT DO NOTHING;
END $$;
REVOKE ALL ON FUNCTION campus.raise_bus_alert(uuid,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.raise_bus_alert(uuid,text,integer) TO campus_api;
-- How many stops of this trip have had their alert.
ALTER TABLE campus.bus_trips ADD COLUMN alerted smallint NOT NULL DEFAULT 0 CHECK(alerted BETWEEN 0 AND 41);
GRANT UPDATE(alerted) ON campus.bus_trips TO campus_api;

-- Who hears about a bus: the guardians of the children with a place at that stop, or on the bus. One alert for
-- several children. A child on approved leave does not count.
CREATE FUNCTION campus.bus_audience(e campus.notification_events) RETURNS TABLE(student_id uuid, guardian_id uuid, facts jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (array_agg(s.id ORDER BY s.name,s.id))[1],l.guardian_id,e.facts||jsonb_build_object('student',
  regexp_replace(string_agg(s.name,', ' ORDER BY s.name,s.id),', ([^,]*)$',' and \1'))
 FROM campus.bus_trips t
 JOIN campus.service_members v ON (v.school_id,v.group_id)=(t.school_id,t.route_id) AND v.ends IS NULL
  AND v.starts<=campus.school_day() AND (e.event='Bus arrived' OR v.stop=e.facts->>'stop')
 JOIN campus.students s ON (s.school_id,s.id)=(v.school_id,v.student_id)
 JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(s.school_id,s.id) AND l.status='Verified'
 WHERE t.school_id=e.school_id AND t.id=(e.facts->>'trip')::uuid
  -- Late news about a bus is wrong news.
  AND e.created>now()-interval '5 minutes' AND (e.event='Bus arrived' OR t.ended IS NULL)
  AND NOT EXISTS(SELECT FROM campus.student_leave x JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(x.school_id,x.enrolment_id)
    WHERE x.school_id=s.school_id AND a.student_id=s.id AND x.status='Approved' AND campus.school_day() BETWEEN x.from_day AND x.to_day)
 GROUP BY l.guardian_id
$$;
REVOKE ALL ON FUNCTION campus.bus_audience(campus.notification_events) FROM PUBLIC;

-- As before, with the phones. A phone alert is made only for a guardian who has one, and bus alerts go first.
CREATE OR REPLACE FUNCTION campus.fan_out_notifications() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e campus.notification_events; total integer := 0; added integer; school text;
BEGIN
 SELECT name INTO school FROM campus.schools WHERE id=campus.school_ctx();
 FOR e IN SELECT * FROM campus.notification_events WHERE school_id=campus.school_ctx() AND processed IS NULL
   AND due<=campus.school_day() ORDER BY event LIKE 'Bus %' DESC,created LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
  INSERT INTO campus.notifications(school_id,event_id,event,student_id,guardian_id,login,channel,destination,subject,body,facts,status)
  SELECT e.school_id,e.id,e.event,a.student_id,a.guardian_id,
   CASE WHEN s.channel IN ('In-app','Phone') THEN p.login END, s.channel,
   CASE s.channel WHEN 'Email' THEN g.email WHEN 'In-app' THEN '' WHEN 'Phone' THEN '' ELSE g.phone END,
   left(campus.render_text(s.subject,f.facts),200),left(campus.render_text(s.body,f.facts),2000),a.facts,
   CASE WHEN o.guardian_id IS NOT NULL THEN 'Opted out' WHEN s.channel='In-app' THEN 'Delivered' ELSE 'Queued' END
  FROM campus.notification_audience(e) a
  JOIN campus.guardians g ON (g.school_id,g.id)=(e.school_id,a.guardian_id)
  CROSS JOIN campus.notification_settings() s
  CROSS JOIN LATERAL (SELECT CASE WHEN s.channel='Phone' THEN a.facts||jsonb_build_object('school',school,
    'first',split_part(a.facts->>'student',' ',1)) ELSE a.facts END AS facts) f
  LEFT JOIN LATERAL (SELECT pl.login FROM campus.portal_logins pl
    JOIN campus.memberships m ON (m.school_id,m.user_id)=(pl.school_id,pl.login)
    WHERE pl.school_id=e.school_id AND pl.guardian_id=a.guardian_id AND m.active AND 'Parent'=ANY(m.profiles)) p ON true
  LEFT JOIN campus.notification_optouts o ON (o.school_id,o.guardian_id,o.event,o.channel)=(e.school_id,a.guardian_id,e.event,s.channel)
  WHERE s.event=e.event AND s.enabled
   AND CASE s.channel WHEN 'In-app' THEN p.login IS NOT NULL WHEN 'Email' THEN g.email<>''
    WHEN 'Phone' THEN EXISTS(SELECT FROM campus.phones h WHERE (h.school_id,h.login)=(e.school_id,p.login))
     -- The words are the same for each bill, so several bills need one alert.
     AND NOT EXISTS(SELECT FROM campus.notifications n WHERE n.school_id=e.school_id AND n.guardian_id=a.guardian_id
      AND n.channel='Phone' AND n.event=e.event AND n.created>now()-CASE e.event WHEN 'Fee due' THEN interval '20 hours'
       WHEN 'Payment receipt' THEN interval '10 minutes' END)
    ELSE g.phone<>'' END
  ON CONFLICT DO NOTHING;
  GET DIAGNOSTICS added = ROW_COUNT;
  UPDATE campus.notification_events SET processed=now(),recipients=added WHERE school_id=e.school_id AND id=e.id;
  total := total+added;
 END LOOP;
 RETURN total;
END $$;

-- Phone alerts have their own queue, so a slow email never holds up a bus. Everything that can change is checked again.
CREATE FUNCTION campus.claim_phone_alerts(most integer) RETURNS TABLE(id uuid, event text, student uuid, subject text, body text,
 facts jsonb, phones jsonb)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item campus.notifications; devices jsonb; problem text;
BEGIN
 -- A worker that stopped in the middle leaves these behind.
 UPDATE campus.notifications n SET status='Queued',updated=now() WHERE n.school_id=campus.school_ctx() AND n.channel='Phone'
  AND n.status='Sending' AND n.updated<now()-interval '2 minutes';
 FOR item IN SELECT * FROM campus.notifications n WHERE n.school_id=campus.school_ctx() AND n.channel='Phone' AND n.status='Queued'
   AND (n.tries=0 OR n.updated<now()-n.tries*interval '15 seconds')
   ORDER BY n.event LIKE 'Bus %' DESC,n.created LIMIT most FOR UPDATE SKIP LOCKED LOOP
  SELECT jsonb_agg(jsonb_build_object('id',h.id,'platform',h.platform,'address',h.address)) INTO devices FROM campus.phones h
   JOIN campus.sessions x ON (x.school_id,x.id)=(h.school_id,h.session_id)
   JOIN campus.memberships m ON (m.school_id,m.user_id)=(h.school_id,h.login)
   JOIN campus.portal_logins p ON (p.school_id,p.login)=(h.school_id,h.login)
   JOIN campus.student_guardians l ON (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id)
   WHERE h.school_id=item.school_id AND h.login=item.login AND x.ended IS NULL AND x.expires>now()
    AND m.active AND 'Parent'=ANY(m.profiles) AND p.guardian_id=item.guardian_id
    AND l.student_id=item.student_id AND l.status='Verified';
  problem := CASE
   WHEN devices IS NULL THEN 'The parent signed out of the app, or is no longer linked to this student.'
   WHEN EXISTS(SELECT FROM campus.notification_optouts o WHERE (o.school_id,o.guardian_id,o.event,o.channel)=
     (item.school_id,item.guardian_id,item.event,'Phone')) THEN 'The parent turned this alert off.'
   WHEN NOT EXISTS(SELECT FROM campus.notification_settings() s WHERE s.event=item.event AND s.channel='Phone' AND s.enabled)
    THEN 'The school turned this alert off.'
   WHEN item.tries>=4 OR item.created<now()-CASE WHEN item.event LIKE 'Bus %' THEN interval '5 minutes' ELSE interval '1 day' END
    THEN 'It was too late to send this.' END;
  UPDATE campus.notifications n SET status=CASE WHEN problem IS NULL THEN 'Sending' ELSE 'Blocked' END,detail=coalesce(problem,''),
   tries=n.tries+1,updated=now() WHERE n.school_id=item.school_id AND n.id=item.id;
  IF problem IS NULL THEN
   RETURN QUERY SELECT item.id,item.event,item.student_id,item.subject,item.body,item.facts,devices;
  END IF;
 END LOOP;
END $$;
-- 'Again' puts an alert back in the queue. `gone` are phones that no longer have the app.
CREATE FUNCTION campus.finish_phone_alert(item uuid, outcome text, note text, gone uuid[]) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF outcome NOT IN ('Sent','Skipped','Failed','Again') THEN RAISE EXCEPTION 'Unknown outcome'; END IF;
 UPDATE campus.notifications SET status=CASE outcome WHEN 'Again' THEN 'Queued' ELSE outcome END,detail=left(note,200),updated=now()
  WHERE school_id=campus.school_ctx() AND id=item AND channel='Phone' AND status='Sending';
 DELETE FROM campus.phones WHERE school_id=campus.school_ctx() AND id=ANY(gone);
END $$;
REVOKE ALL ON FUNCTION campus.claim_phone_alerts(integer),campus.finish_phone_alert(uuid,text,text,uuid[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.claim_phone_alerts(integer),campus.finish_phone_alert(uuid,text,text,uuid[]) TO campus_worker;

-- Every change must apply exactly once, or the migration stops.
DO $$
DECLARE r record; body text;
BEGIN
 FOR r IN SELECT * FROM (VALUES
  ('claim_notification','n.status=''Queued''','n.status=''Queued'' AND n.channel<>''Phone'''),
  ('notification_audience',' ELSIF e.event=''Result published'' THEN',' ELSIF e.event IN (''Bus near'',''Bus arrived'') THEN
  RETURN QUERY SELECT b.student_id,b.guardian_id,b.facts FROM campus.bus_audience(e) b;
  RETURN;
 ELSIF e.event=''Result published'' THEN'),
  ('notification_audience','''title'',n.title,','''noticeId'',n.id,''title'',n.title,')
 ) x(name,old,new) LOOP
  SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p WHERE p.pronamespace='campus'::regnamespace AND p.proname=r.name;
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN RAISE EXCEPTION 'Cannot update %',r.name; END IF;
  EXECUTE replace(body,r.old,r.new);
 END LOOP;
END $$;
