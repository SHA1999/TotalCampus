-- Which emails somebody at the school has opened, and a thank-you to people who write for the first time.
-- See docs/crm.md, "Incoming email".

-- Counted for the school, because the mailbox is shared. Everything stored before this counts as opened.
ALTER TABLE campus.interactions ADD COLUMN seen timestamptz DEFAULT now();
ALTER TABLE campus.interactions ALTER COLUMN seen DROP DEFAULT;
CREATE INDEX unopened_emails ON campus.interactions(school_id,lead)
 WHERE seen IS NULL AND channel='Email' AND direction='Inbound';
ALTER TABLE campus.unknown_mail ADD COLUMN seen timestamptz DEFAULT now();
ALTER TABLE campus.unknown_mail ALTER COLUMN seen DROP DEFAULT;
GRANT UPDATE(seen) ON campus.unknown_mail TO campus_api;

CREATE OR REPLACE FUNCTION campus.message_kinds() RETURNS text[] LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS
$$ SELECT ARRAY['Enquiry','Invitation','Reminder','Corrections','Payment','Payment failed','Confirmation',
 'Sign-in details','Cancelled','Review request'] $$;

-- One row per address, so nobody is thanked twice and two mail systems cannot keep answering each other.
-- The sender is not a lead yet, so this cannot be a row of lead_messages.
CREATE TABLE campus.enquiry_replies (
  school_id text NOT NULL REFERENCES campus.schools,
  sender text NOT NULL CHECK(length(sender) BETWEEN 1 AND 200 AND sender=lower(sender)),
  sender_name text NOT NULL DEFAULT '' CHECK(length(sender_name)<=80),
  -- The mailbox they wrote to. The answer comes from the same one.
  provider text NOT NULL CHECK(provider IN ('Gmail','Outlook')),
  status text NOT NULL DEFAULT 'Queued' CHECK(status IN ('Queued','Sending','Sent','Failed','Review','Cancelled')),
  detail text NOT NULL DEFAULT '' CHECK(length(detail)<=200),
  subject text NOT NULL DEFAULT '' CHECK(length(subject)<=160),
  body text NOT NULL DEFAULT '' CHECK(length(body)<=2000),
  external_id text,
  attempts integer NOT NULL DEFAULT 0,
  send_after timestamptz NOT NULL DEFAULT now(),
  created timestamptz NOT NULL DEFAULT now(),
  updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,sender)
);
CREATE INDEX queued_enquiry_replies ON campus.enquiry_replies(school_id,send_after) WHERE status='Queued';
ALTER TABLE campus.enquiry_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.enquiry_replies FORCE ROW LEVEL SECURITY;
-- The same people who see mail from new senders.
CREATE POLICY lead_staff ON campus.enquiry_replies TO campus_api
 USING (school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','Counsellor']))
 WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','Counsellor']));
GRANT SELECT,DELETE,INSERT(school_id,sender,sender_name,provider),
 UPDATE(status,detail,subject,body,external_id,attempts,send_after,updated) ON campus.enquiry_replies TO campus_api;
CREATE TRIGGER wake_worker AFTER INSERT ON campus.enquiry_replies
 FOR EACH ROW EXECUTE FUNCTION campus.wake_worker('messages');

-- As before, except that a message the automation member sends is not the first reply the staff owe a family.
CREATE OR REPLACE FUNCTION campus.finish_delivery(item_id uuid, receipt text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item campus.interactions;
BEGIN
 UPDATE campus.interactions SET status=CASE WHEN receipt IS NULL THEN 'Review'
  WHEN channel='Call' THEN 'Dialling' ELSE 'Sent' END, external_id=receipt
  WHERE school_id=campus.school_ctx() AND id=item_id AND status='Sending' RETURNING * INTO item;
 IF NOT FOUND THEN RETURN; END IF;
 IF receipt IS NOT NULL AND item.channel<>'Call' AND item.actor<>'automation' THEN
   UPDATE campus.contacts SET responded=coalesce(responded,now()) WHERE school_id=item.school_id AND lead=item.lead;
 END IF;
 INSERT INTO campus.events(school_id,enquiry_id,actor,action) VALUES(item.school_id,item.lead,item.actor,item.provider||' · '||item.status);
END $$;
