-- Campaign spend, nurture sequences, campus visits and referrals.

-- A marketing campaign. Leads belong to it when their Campaign field has the same name.
CREATE TABLE campus.campaigns (
 school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 source text NOT NULL CHECK(length(source) BETWEEN 1 AND 40),
 starts date NOT NULL, ends date,
 -- Paise.
 spend bigint NOT NULL DEFAULT 0 CHECK(spend BETWEEN 0 AND 100000000000),
 active boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(school_id,id),
 CHECK(ends IS NULL OR ends>=starts)
);
CREATE UNIQUE INDEX campaign_name ON campus.campaigns(school_id,lower(name));

-- Messages and tasks sent on a schedule after a lead reaches a stage, until the family replies.
CREATE TABLE campus.sequences (
 school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 80),
 stage text NOT NULL CHECK(stage IN ('New','Contacted','Visit scheduled','Applied')),
 sources text[] NOT NULL DEFAULT '{}' CHECK(cardinality(sources)<=10),
 -- [{days, channel: Email|WhatsApp|Task, subject, body}], checked by the API.
 steps jsonb NOT NULL CHECK(jsonb_typeof(steps)='array' AND jsonb_array_length(steps) BETWEEN 1 AND 8),
 active boolean NOT NULL DEFAULT true,
 version integer NOT NULL DEFAULT 1,
 PRIMARY KEY(school_id,id)
);
CREATE TABLE campus.sequence_runs (
 school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
 sequence_id uuid NOT NULL, lead uuid NOT NULL,
 step integer NOT NULL DEFAULT 0,
 due timestamptz NOT NULL,
 status text NOT NULL DEFAULT 'Active' CHECK(status IN ('Active','Done','Stopped')),
 reason text NOT NULL DEFAULT '' CHECK(length(reason)<=120),
 started timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,id),
 UNIQUE(school_id,sequence_id,lead),
 FOREIGN KEY(school_id,sequence_id) REFERENCES campus.sequences ON DELETE CASCADE,
 FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries
);
CREATE INDEX sequence_due ON campus.sequence_runs(school_id,due) WHERE status='Active';
CREATE INDEX sequence_lead ON campus.sequence_runs(school_id,lead);

-- A campus tour, counselling meeting or entrance test booked for a lead.
CREATE TABLE campus.visits (
 school_id text NOT NULL, id uuid NOT NULL,
 lead uuid NOT NULL,
 kind text NOT NULL CHECK(kind IN ('Campus tour','Counselling','Entrance test')),
 starts timestamptz NOT NULL,
 host text NOT NULL,
 status text NOT NULL DEFAULT 'Scheduled' CHECK(status IN ('Scheduled','Attended','No show','Cancelled')),
 note text NOT NULL DEFAULT '' CHECK(length(note)<=300),
 version integer NOT NULL DEFAULT 1,
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries,
 FOREIGN KEY(school_id,host) REFERENCES campus.memberships
);
CREATE INDEX visit_day ON campus.visits(school_id,starts);
CREATE INDEX visit_lead ON campus.visits(school_id,lead);

-- Who referred the family, and whether the referral reward is owed.
ALTER TABLE campus.enquiries
 ADD COLUMN referred_by text NOT NULL DEFAULT '' CHECK(length(referred_by)<=120),
 ADD COLUMN referral_reward text NOT NULL DEFAULT 'None' CHECK(referral_reward IN ('None','Due','Paid'));
GRANT UPDATE(referred_by,referral_reward) ON campus.enquiries TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['campaigns','sequences','sequence_runs','visits'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY staff_only ON campus.%I AS RESTRICTIVE TO campus_api
    USING (NOT (SELECT campus.family_only())) WITH CHECK (NOT (SELECT campus.family_only()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['campaigns','sequences'] LOOP
  EXECUTE format('CREATE POLICY crm_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'',''CRM User'',''Counsellor'',''Viewer'']))',t);
  EXECUTE format('CREATE POLICY crm_manage ON campus.%I TO campus_api USING (
    school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'']))
    WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'']))',t);
  EXECUTE format('GRANT SELECT,INSERT,UPDATE,DELETE ON campus.%I TO campus_api',t);
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.%I
    FOR EACH ROW EXECUTE FUNCTION campus.audit_change()',t);
 END LOOP;
END $$;

-- Runs and visits follow the lead: whoever can see the lead's contact can see them.
CREATE POLICY lead_read ON campus.sequence_runs FOR SELECT TO campus_api USING (
 school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.contacts c WHERE c.school_id=sequence_runs.school_id AND c.lead=sequence_runs.lead));
CREATE POLICY lead_stop ON campus.sequence_runs FOR UPDATE TO campus_api USING (
 school_id=campus.school_ctx() AND NOT campus.has_role(ARRAY['Viewer'])
 AND EXISTS(SELECT FROM campus.contacts c WHERE c.school_id=sequence_runs.school_id AND c.lead=sequence_runs.lead))
 WITH CHECK (school_id=campus.school_ctx() AND status='Stopped');
GRANT SELECT,UPDATE(status,reason) ON campus.sequence_runs TO campus_api;

CREATE POLICY lead_read ON campus.visits FOR SELECT TO campus_api USING (
 school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.contacts c WHERE c.school_id=visits.school_id AND c.lead=visits.lead));
CREATE POLICY lead_write ON campus.visits FOR INSERT TO campus_api WITH CHECK (
 school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor'])
 AND EXISTS(SELECT FROM campus.contacts c WHERE c.school_id=visits.school_id AND c.lead=visits.lead));
CREATE POLICY lead_change ON campus.visits FOR UPDATE TO campus_api USING (
 school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor'])
 AND EXISTS(SELECT FROM campus.contacts c WHERE c.school_id=visits.school_id AND c.lead=visits.lead))
 WITH CHECK (school_id=campus.school_ctx());
GRANT SELECT,INSERT(school_id,id,lead,kind,starts,host,note),UPDATE(kind,starts,host,status,note,version)
 ON campus.visits TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.visits
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

ALTER TABLE campus.staff_alerts DROP CONSTRAINT staff_alerts_kind_check;
ALTER TABLE campus.staff_alerts ADD CONSTRAINT staff_alerts_kind_check
 CHECK(kind IN ('Assigned','Reply','Task','Overdue','Escalated','Visit','Repeat','Referral'));

-- Starts matching sequences when a lead reaches a stage, and stops them when it is closed.
CREATE FUNCTION campus.sequence_enrol() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='UPDATE' AND OLD.stage=NEW.stage THEN RETURN NULL; END IF;
 IF NEW.stage IN ('Admitted','Lost') THEN
  UPDATE campus.sequence_runs SET status='Stopped',reason='Lead '||lower(NEW.stage)
   WHERE school_id=NEW.school_id AND lead=NEW.id AND status='Active';
  RETURN NULL;
 END IF;
 INSERT INTO campus.sequence_runs(school_id,sequence_id,lead,due)
 SELECT s.school_id,s.id,NEW.id,now()+make_interval(days=>coalesce((s.steps->0->>'days')::int,0))
 FROM campus.sequences s
 WHERE s.school_id=NEW.school_id AND s.active AND s.stage=NEW.stage
  AND (cardinality(s.sources)=0 OR NEW.source=ANY(s.sources))
 ON CONFLICT DO NOTHING;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.sequence_enrol() FROM PUBLIC;
CREATE TRIGGER sequence_enrol AFTER INSERT OR UPDATE OF stage ON campus.enquiries
 FOR EACH ROW EXECUTE FUNCTION campus.sequence_enrol();

-- A family reply ends every running sequence for that lead.
CREATE FUNCTION campus.sequence_reply() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.sequence_runs SET status='Stopped',reason='Family replied'
  WHERE school_id=NEW.school_id AND lead=NEW.lead AND status='Active';
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.sequence_reply() FROM PUBLIC;
CREATE TRIGGER sequence_reply AFTER INSERT ON campus.interactions
 FOR EACH ROW WHEN (NEW.direction='Inbound' AND NEW.channel<>'Call') EXECUTE FUNCTION campus.sequence_reply();

-- Admission makes a referral reward due, and tells the CRM managers.
CREATE FUNCTION campus.referral_due() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.stage='Admitted' AND OLD.stage<>'Admitted' AND NEW.referred_by<>'' AND NEW.referral_reward='None' THEN
  NEW.referral_reward := 'Due';
  PERFORM campus.alert_staff(NEW.school_id,m.user_id,'Referral',NEW.id,
    left('Referral reward due to '||NEW.referred_by||' for '||NEW.student,300))
  FROM campus.memberships m WHERE m.school_id=NEW.school_id AND m.active
   AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','CRM Admin','CRM Manager'];
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.referral_due() FROM PUBLIC;
CREATE TRIGGER referral_due BEFORE UPDATE OF stage ON campus.enquiries
 FOR EACH ROW EXECUTE FUNCTION campus.referral_due();

-- Run by the worker: sends each due sequence step. mailer is Gmail or Outlook. Live tells it which
-- connectors deliver for real; demo is true outside staff mode, where messages are only recorded.
CREATE FUNCTION campus.run_sequences(target text, mailer text, email_live boolean, whatsapp_live boolean, demo boolean)
RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 k record; st jsonb; ch text; subj text; msg text; why text; live boolean; n integer := 0; total integer;
BEGIN
 IF mailer NOT IN ('Gmail','Outlook') THEN RAISE EXCEPTION 'Unknown mail connector'; END IF;
 FOR k IN SELECT r.id,r.lead,r.step,s.name,s.steps,c.owner,c.email,c.phone,c.opted,e.student,e.guardian
   FROM campus.sequence_runs r
   JOIN campus.sequences s ON (s.school_id,s.id)=(r.school_id,r.sequence_id)
   JOIN campus.enquiries e ON (e.school_id,e.id)=(r.school_id,r.lead)
   JOIN campus.contacts c ON (c.school_id,c.lead)=(r.school_id,r.lead)
   WHERE r.school_id=target AND r.status='Active' AND r.due<=now()
   ORDER BY r.due LIMIT 100 FOR UPDATE OF r SKIP LOCKED
 LOOP
  n := n+1;
  st := k.steps->k.step;
  total := jsonb_array_length(k.steps);
  ch := st->>'channel';
  subj := replace(replace(coalesce(st->>'subject',''),'{{guardian}}',k.guardian),'{{student}}',k.student);
  msg := replace(replace(coalesce(st->>'body',''),'{{guardian}}',k.guardian),'{{student}}',k.student);
  why := NULL;
  IF ch='Task' THEN
   INSERT INTO campus.tasks(school_id,lead,owner,title,priority,due)
   VALUES(target,k.lead,k.owner,left(coalesce(nullif(subj,''),msg),120),'Normal',(now() AT TIME ZONE 'Asia/Kolkata')::date);
  ELSE
   live := CASE WHEN ch='Email' THEN email_live ELSE whatsapp_live END;
   why := CASE
    WHEN ch='Email' AND k.email='' THEN 'no email address'
    WHEN ch='WhatsApp' AND (k.phone='' OR NOT k.opted) THEN 'no WhatsApp opt-in'
    WHEN EXISTS(SELECT FROM campus.preferences p WHERE p.school_id=target
      AND p.provider=CASE WHEN ch='Email' THEN mailer ELSE 'WhatsApp' END AND NOT p.enabled) THEN 'connector turned off'
    WHEN NOT live AND NOT demo THEN 'connector not live'
    WHEN live AND ch='WhatsApp' AND subj !~ '^[a-z0-9_]{1,100}$' THEN 'needs an approved template name'
    WHEN ch='Email' AND subj='' THEN 'no subject' END;
   IF why IS NULL THEN
    INSERT INTO campus.interactions(school_id,lead,actor,channel,direction,provider,destination,subject,body,status)
    VALUES(target,k.lead,k.owner,ch,'Outbound',CASE WHEN ch='Email' THEN mailer ELSE 'WhatsApp' END,
     CASE WHEN ch='Email' THEN k.email ELSE k.phone END,left(subj,140),left(msg,4000),
     CASE WHEN live THEN 'Queued' ELSE 'Demo sent' END);
   END IF;
  END IF;
  INSERT INTO campus.events(school_id,enquiry_id,actor,action)
  VALUES(target,k.lead,'staff-'||target,left('Sequence “'||k.name||'” step '||(k.step+1)||
   CASE WHEN why IS NULL THEN ' · '||ch ELSE ' skipped · '||why END,200));
  IF k.step+1>=total THEN
   UPDATE campus.sequence_runs SET status='Done',step=k.step+1 WHERE school_id=target AND id=k.id;
  ELSE
   UPDATE campus.sequence_runs SET step=k.step+1,
    due=now()+make_interval(days=>greatest(coalesce((k.steps->(k.step+1)->>'days')::int,0)-coalesce((st->>'days')::int,0),0))
    WHERE school_id=target AND id=k.id;
  END IF;
 END LOOP;
 RETURN n;
END $$;
REVOKE ALL ON FUNCTION campus.run_sequences(text,text,boolean,boolean,boolean) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.run_sequences(text,text,boolean,boolean,boolean) TO campus_worker;

-- The host hears about a visit someone else booked or moved for them.
CREATE FUNCTION campus.alert_visit() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.status='Scheduled' AND NEW.host IS DISTINCT FROM campus.user_ctx() THEN
  PERFORM campus.alert_staff(NEW.school_id,NEW.host,'Visit',NEW.lead,
   NEW.kind||' on '||to_char(NEW.starts AT TIME ZONE 'Asia/Kolkata','DD Mon, HH24:MI')||': '
   ||campus.lead_label(NEW.school_id,NEW.lead));
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.alert_visit() FROM PUBLIC;
CREATE TRIGGER alert_visit AFTER INSERT OR UPDATE OF host,starts ON campus.visits
 FOR EACH ROW EXECUTE FUNCTION campus.alert_visit();
