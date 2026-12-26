-- Why a message was not delivered, in words for staff.
ALTER TABLE campus.interactions ADD COLUMN detail text NOT NULL DEFAULT '' CHECK(length(detail)<=200);

ALTER TABLE campus.staff_alerts DROP CONSTRAINT staff_alerts_kind_check;
ALTER TABLE campus.staff_alerts ADD CONSTRAINT staff_alerts_kind_check
 CHECK(kind IN ('Assigned','Reply','Task','Overdue','Escalated','Visit','Repeat','Referral','Not delivered'));

CREATE OR REPLACE FUNCTION campus.alert_on_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE who text;
BEGIN
 -- An uploaded list raises one alert for each owner instead.
 IF campus.lead_import_mode()<>'' THEN RETURN NULL; END IF;
 IF TG_TABLE_NAME='assignment_log' THEN
  IF NEW.owner IS DISTINCT FROM NEW.actor THEN
   PERFORM campus.alert_staff(NEW.school_id,NEW.owner,
    CASE WHEN NEW.reason='Escalation' THEN 'Escalated' ELSE 'Assigned' END,NEW.lead,
    'New lead for you: '||campus.lead_label(NEW.school_id,NEW.lead)
    ||CASE WHEN NEW.reason='Escalation' THEN ', moved after a missed first response' ELSE '' END);
  END IF;
 ELSIF TG_TABLE_NAME='interactions' THEN
  SELECT owner INTO who FROM campus.contacts WHERE school_id=NEW.school_id AND lead=NEW.lead;
  IF TG_OP='UPDATE' THEN
   PERFORM campus.alert_staff(NEW.school_id,who,'Not delivered',NEW.lead,
    'Email not delivered to '||campus.lead_label(NEW.school_id,NEW.lead)||'. '||NEW.detail);
  -- Several emails saved together, such as those of a sender who was just added, raise one alert.
  -- now() is the start of the transaction, so it is the same for all of them.
  ELSIF NEW.direction='Inbound' AND NOT EXISTS(SELECT FROM campus.staff_alerts a WHERE a.school_id=NEW.school_id
    AND a.lead=NEW.lead AND a.login=who AND a.kind='Reply' AND a.created=now()) THEN
   PERFORM campus.alert_staff(NEW.school_id,who,'Reply',NEW.lead,
    CASE WHEN NEW.channel='Call' THEN 'Incoming call about ' ELSE NEW.channel||' reply about ' END
    ||campus.lead_label(NEW.school_id,NEW.lead));
  END IF;
 ELSIF TG_TABLE_NAME='tasks' THEN
  IF (TG_OP='INSERT' OR OLD.owner<>NEW.owner) AND NEW.owner IS DISTINCT FROM campus.user_ctx() AND NOT NEW.done THEN
   PERFORM campus.alert_staff(NEW.school_id,NEW.owner,'Task',NEW.lead,
    'Task for you: '||NEW.title||' · '||campus.lead_label(NEW.school_id,NEW.lead));
  END IF;
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER alert_returned AFTER UPDATE OF status ON campus.interactions
 FOR EACH ROW WHEN (NEW.status='Failed' AND OLD.status<>'Failed' AND NEW.channel='Email' AND NEW.direction='Outbound')
 EXECUTE FUNCTION campus.alert_on_change();
