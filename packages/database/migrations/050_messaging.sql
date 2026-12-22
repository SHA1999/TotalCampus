-- Which channels a school uses, which service carries its SMS, and the rule behind each message to a family.
-- Upstream references: Frappe Notification and SMS Settings. See docs/messaging.md.

-- One row per school. A missing row means the defaults.
CREATE TABLE campus.message_settings (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  -- The channels the school allows, in the order they are tried. A channel left out is never used.
  channels text[] NOT NULL DEFAULT '{WhatsApp,Email,SMS}'
    CHECK(channels <@ ARRAY['WhatsApp','Email','SMS'] AND cardinality(channels)<=3),
  -- A Twilio account saved for calls sends no SMS unless the school chooses it here.
  sms_provider text NOT NULL DEFAULT 'None' CHECK(sms_provider IN ('None','MSG91','Twilio')),
  -- The MSG91 template for sign-in codes. It has one variable named code.
  code_template text NOT NULL DEFAULT '' CHECK(code_template ~ '^[A-Za-z0-9_-]{0,60}$'),
  -- SMS parts in a calendar month. Sign-in codes are not counted.
  sms_limit integer NOT NULL DEFAULT 1000 CHECK(sms_limit BETWEEN 0 AND 1000000),
  review_url text NOT NULL DEFAULT '' CHECK(length(review_url)<=300 AND (review_url='' OR review_url LIKE 'https://%')),
  -- Reminders and review requests wait for these hours, India time.
  opens integer NOT NULL DEFAULT 9, closes integer NOT NULL DEFAULT 20,
  version integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  CHECK(opens>=0 AND closes<=24 AND opens<closes),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

CREATE FUNCTION campus.message_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['Invitation','Reminder','Corrections','Payment','Payment failed','Confirmation','Cancelled','Review request'] $$;

-- A school's changes to one message. A missing row means the built-in wording and the school's channels.
CREATE TABLE campus.message_rules (
  school_id text NOT NULL REFERENCES campus.schools,
  kind text NOT NULL CHECK(kind=ANY(campus.message_kinds())),
  enabled boolean NOT NULL,
  -- Empty follows the school's channels.
  channels text[] NOT NULL DEFAULT '{}' CHECK(channels <@ ARRAY['WhatsApp','Email','SMS'] AND cardinality(channels)<=3),
  delay_days integer NOT NULL DEFAULT 0 CHECK(delay_days BETWEEN 0 AND 90),
  subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 160),
  body text NOT NULL CHECK(length(body) BETWEEN 3 AND 1000),
  -- Identifiers of the wording approved outside CampusWeave.
  sms_template text NOT NULL DEFAULT '' CHECK(sms_template ~ '^[A-Za-z0-9_-]{0,60}$'),
  whatsapp_template text NOT NULL DEFAULT '' CHECK(whatsapp_template ~ '^[a-z0-9_]{0,100}$'),
  version integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  PRIMARY KEY(school_id,kind),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['message_settings','message_rules'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY messaging_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.onboarding_reader()))',t);
  EXECUTE format('CREATE POLICY messaging_write ON campus.%I TO campus_api USING (
    school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'']))
    WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'']))',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.%I
    FOR EACH ROW EXECUTE FUNCTION campus.audit_change()',t);
 END LOOP;
END $$;
GRANT SELECT,INSERT(school_id,channels,sms_provider,code_template,sms_limit,review_url,opens,closes,actor),
 UPDATE(channels,sms_provider,code_template,sms_limit,review_url,opens,closes,version,actor)
 ON campus.message_settings TO campus_api;
GRANT SELECT,INSERT(school_id,kind,enabled,channels,delay_days,subject,body,sms_template,whatsapp_template,actor),
 UPDATE(enabled,channels,delay_days,subject,body,sms_template,whatsapp_template,version,actor)
 ON campus.message_rules TO campus_api;

-- The onboarding outbox becomes the outbox for every rule. Each row is one channel tried for one message.
ALTER TABLE campus.onboarding_messages RENAME TO lead_messages;
ALTER INDEX campus.queued_onboarding_messages RENAME TO queued_lead_messages;
ALTER TABLE campus.lead_messages ADD COLUMN lead_id uuid;
UPDATE campus.lead_messages m SET lead_id=o.lead_id FROM campus.onboardings o
 WHERE (o.school_id,o.id)=(m.school_id,m.onboarding_id);
DO $$
DECLARE c text;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='campus.lead_messages'::regclass AND contype='c'
  AND (pg_get_constraintdef(oid) LIKE '%purpose%' OR pg_get_constraintdef(oid) LIKE '%channel%'
   OR pg_get_constraintdef(oid) LIKE '%status%' OR pg_get_constraintdef(oid) LIKE '%destination%') LOOP
  EXECUTE format('ALTER TABLE campus.lead_messages DROP CONSTRAINT %I',c);
 END LOOP;
END $$;
ALTER TABLE campus.lead_messages
 ALTER COLUMN lead_id SET NOT NULL,
 ALTER COLUMN onboarding_id DROP NOT NULL,
 -- What fills the placeholders. Approved SMS and WhatsApp wording takes these instead of the body.
 ADD COLUMN facts jsonb NOT NULL DEFAULT '{}',
 ADD COLUMN send_after timestamptz NOT NULL DEFAULT now(),
 ADD COLUMN attempts integer NOT NULL DEFAULT 0,
 ADD COLUMN sent_by text,
 -- SMS parts of the wording as sent, with its links filled in.
 ADD COLUMN parts integer NOT NULL DEFAULT 0 CHECK(parts>=0),
 ADD FOREIGN KEY(school_id,lead_id) REFERENCES campus.enquiries,
 ADD FOREIGN KEY(school_id,sent_by) REFERENCES campus.memberships,
 ADD CONSTRAINT message_purpose CHECK(purpose=ANY(campus.message_kinds())),
 -- By hand is a message no channel could carry. Staff send it themselves.
 ADD CONSTRAINT message_channel CHECK(channel IN ('Email','SMS','WhatsApp','By hand')),
 ADD CONSTRAINT message_destination CHECK(length(destination) BETWEEN 1 AND 200),
 ADD CONSTRAINT message_status CHECK(status IN ('Scheduled','Queued','Sending','Sent','Delivered','Failed','Refused',
  'Skipped','Review','Needs sending','Sent by hand','Cancelled')),
 ADD CONSTRAINT message_cause UNIQUE(school_id,lead_id,key,channel);
CREATE INDEX lead_message_receipt ON campus.lead_messages(school_id,external_id) WHERE external_id IS NOT NULL;
CREATE INDEX lead_message_todo ON campus.lead_messages(school_id,created) WHERE status='Needs sending';
CREATE INDEX scheduled_lead_messages ON campus.lead_messages(school_id,send_after) WHERE status='Scheduled';
DROP POLICY assigned_leads ON campus.lead_messages;
CREATE POLICY assigned_leads ON campus.lead_messages AS RESTRICTIVE TO campus_api
 USING(NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.contacts c
  WHERE (c.school_id,c.lead)=(lead_messages.school_id,lead_messages.lead_id)));
GRANT INSERT(lead_id,facts,send_after,status),
 UPDATE(channel,destination,subject,body,facts,send_after,attempts,sent_by,parts) ON campus.lead_messages TO campus_api;

-- Consent to SMS is separate from WhatsApp, and ends when the number changes.
ALTER TABLE campus.contacts ADD COLUMN sms_opted boolean NOT NULL DEFAULT false;
CREATE FUNCTION campus.sms_consent() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.phone IS DISTINCT FROM OLD.phone THEN NEW.sms_opted := false; END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.sms_consent() FROM PUBLIC;
CREATE TRIGGER sms_consent BEFORE UPDATE OF phone ON campus.contacts
 FOR EACH ROW EXECUTE FUNCTION campus.sms_consent();

-- An admission schedules the review request, once per mobile number, however many children the family has.
CREATE FUNCTION campus.schedule_review() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r campus.message_rules;
BEGIN
 IF NEW.stage<>'Admitted' OR OLD.stage='Admitted' THEN RETURN NULL; END IF;
 SELECT * INTO r FROM campus.message_rules WHERE school_id=NEW.school_id AND kind='Review request' AND enabled;
 IF NOT FOUND OR EXISTS(SELECT FROM campus.lead_messages m JOIN campus.enquiries e ON (e.school_id,e.id)=(m.school_id,m.lead_id)
   WHERE m.school_id=NEW.school_id AND m.purpose='Review request' AND e.phone=NEW.phone AND NEW.phone<>'') THEN
  RETURN NULL;
 END IF;
 INSERT INTO campus.lead_messages(school_id,lead_id,key,purpose,channel,destination,subject,body,status,send_after)
 VALUES(NEW.school_id,NEW.id,'review','Review request','By hand','Not chosen yet',r.subject,r.body,'Scheduled',
  now()+make_interval(days=>r.delay_days)) ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.schedule_review() FROM PUBLIC;
CREATE TRIGGER schedule_review AFTER UPDATE OF stage ON campus.enquiries
 FOR EACH ROW EXECUTE FUNCTION campus.schedule_review();

-- 160 plain characters fit one SMS and 153 each in a longer one. Other scripts and symbols fit 70 and 67.
CREATE FUNCTION campus.sms_parts(body text) RETURNS integer LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN octet_length(body)=length(body)
  THEN CASE WHEN length(body)<=160 THEN 1 ELSE ceil(length(body)/153.0)::integer END
  ELSE CASE WHEN length(body)<=70 THEN 1 ELSE ceil(length(body)/67.0)::integer END END
$$;

-- Alerts keep what filled their placeholders, for services that send approved wording.
ALTER TABLE campus.notifications ADD COLUMN facts jsonb NOT NULL DEFAULT '{}';
ALTER TABLE campus.notification_templates ADD COLUMN provider_template text NOT NULL DEFAULT ''
 CHECK(provider_template ~ '^[A-Za-z0-9_-]{0,100}$');
GRANT INSERT(provider_template),UPDATE(provider_template) ON campus.notification_templates TO campus_api;
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.notifications'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%Opted out%' AND pg_get_constraintdef(oid) LIKE '%Queued%';
 EXECUTE format('ALTER TABLE campus.notifications DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.notifications ADD CONSTRAINT notification_status CHECK(status IN
 ('Delivered','Read','Queued','Sending','Sent','Failed','Review','Skipped','Blocked','Opted out'));
CREATE INDEX notification_receipt ON campus.notifications(school_id,external_id) WHERE external_id IS NOT NULL;
CREATE INDEX lead_message_month ON campus.lead_messages(school_id,updated) WHERE channel='SMS';
CREATE INDEX notification_month ON campus.notifications(school_id,updated) WHERE channel='SMS';

CREATE OR REPLACE FUNCTION campus.fan_out_notifications() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE e campus.notification_events; total integer := 0; added integer;
BEGIN
 FOR e IN SELECT * FROM campus.notification_events WHERE school_id=campus.school_ctx() AND processed IS NULL
   AND due<=campus.school_day() ORDER BY created LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
  INSERT INTO campus.notifications(school_id,event_id,event,student_id,guardian_id,login,channel,destination,subject,body,facts,status)
  SELECT e.school_id,e.id,e.event,a.student_id,a.guardian_id,
   CASE WHEN s.channel='In-app' THEN p.login END, s.channel,
   CASE s.channel WHEN 'Email' THEN g.email WHEN 'In-app' THEN '' ELSE g.phone END,
   left(campus.render_text(s.subject,a.facts),200),left(campus.render_text(s.body,a.facts),2000),a.facts,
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

DROP FUNCTION campus.claim_notification();
CREATE FUNCTION campus.claim_notification() RETURNS TABLE(id uuid, channel text, destination text, subject text, body text, facts jsonb,
 template text)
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
  RETURN QUERY SELECT item.id,item.channel,item.destination,item.subject,item.body,item.facts,
   coalesce((SELECT t.provider_template FROM campus.notification_templates t
    WHERE (t.school_id,t.event,t.channel)=(item.school_id,item.event,item.channel)),'');
 ELSE
  UPDATE campus.notifications n SET status='Blocked',detail='The address, link, opt-out or template changed before sending.',
   updated=now() WHERE n.school_id=item.school_id AND n.id=item.id;
 END IF;
END $$;

REVOKE ALL ON FUNCTION campus.claim_notification() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.claim_notification() TO campus_worker;

-- The wording an alert used, so an approved template gets only the values it names.
CREATE FUNCTION campus.alert_wording(item uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.body FROM campus.notifications n JOIN campus.notification_settings() s ON (s.event,s.channel)=(n.event,n.channel)
 WHERE n.school_id=campus.school_ctx() AND n.id=item
$$;
REVOKE ALL ON FUNCTION campus.alert_wording(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.alert_wording(uuid) TO campus_worker;

-- What any sender needs to know: allowed channels, the SMS service and how much of the month's limit is used.
-- Parents asking for a sign-in code and the worker cannot read the settings table, so this answers for them.
CREATE FUNCTION campus.message_route() RETURNS TABLE(channels text[], sms_provider text, code_template text,
 sms_limit integer, sms_used integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(s.channels,ARRAY['WhatsApp','Email','SMS']),coalesce(s.sms_provider,'None'),coalesce(s.code_template,''),
  coalesce(s.sms_limit,1000),(
   SELECT coalesce(sum(x.parts),0)::integer FROM (
    SELECT m.parts FROM campus.lead_messages m WHERE m.school_id=campus.school_ctx() AND m.channel='SMS'
     AND m.status IN ('Sending','Sent','Delivered','Failed','Review') AND m.updated>=b.since
    UNION ALL
    SELECT campus.sms_parts(n.body) FROM campus.notifications n WHERE n.school_id=campus.school_ctx() AND n.channel='SMS'
     AND n.status IN ('Sending','Sent','Delivered','Failed','Review') AND n.updated>=b.since) x)
 FROM (SELECT date_trunc('month',now() AT TIME ZONE 'Asia/Kolkata') AT TIME ZONE 'Asia/Kolkata' AS since) b
 LEFT JOIN campus.message_settings s ON s.school_id=campus.school_ctx()
$$;

-- A provider's delivery report for a family alert.
CREATE FUNCTION campus.report_notification(receipt text, via text, outcome text, note text) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF outcome NOT IN ('Delivered','Failed') OR NOT campus.has_role(ARRAY['Admin']) THEN RETURN false; END IF;
 UPDATE campus.notifications SET status=outcome,detail=left(note,200),updated=now()
  WHERE school_id=campus.school_ctx() AND external_id=receipt AND channel=via AND login IS NULL AND status='Sent';
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION campus.message_kinds(),campus.sms_parts(text),campus.message_route(),
 campus.report_notification(text,text,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.message_kinds() TO campus_api;
GRANT EXECUTE ON FUNCTION campus.sms_parts(text),campus.message_route() TO campus_api,campus_worker;
GRANT EXECUTE ON FUNCTION campus.report_notification(text,text,text,text) TO campus_api;
