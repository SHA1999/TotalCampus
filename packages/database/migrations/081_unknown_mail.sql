-- Email from people who are not leads yet. Staff add the sender as a lead or dismiss the email.
CREATE TABLE campus.unknown_mail (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL DEFAULT gen_random_uuid(),
  provider text NOT NULL CHECK(provider IN ('Gmail','Outlook')),
  external_id text NOT NULL CHECK(length(external_id) BETWEEN 1 AND 500),
  sender text NOT NULL CHECK(length(sender) BETWEEN 1 AND 200),
  sender_name text NOT NULL DEFAULT '' CHECK(length(sender_name)<=80),
  subject text NOT NULL DEFAULT '' CHECK(length(subject)<=200),
  body text NOT NULL DEFAULT '' CHECK(length(body)<=4000),
  received timestamptz NOT NULL DEFAULT now(),
  -- Automatic covers newsletters and no-reply mail. It and Dismissed keep no contents.
  status text NOT NULL DEFAULT 'New' CHECK(status IN ('New','Added','Dismissed','Automatic')),
  lead uuid, decided_by text, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,provider,external_id),
  FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries ON DELETE CASCADE,
  FOREIGN KEY(school_id,decided_by) REFERENCES campus.memberships,
  CHECK((status='Added')=(lead IS NOT NULL)),
  CHECK(status NOT IN ('Dismissed','Automatic') OR (subject='' AND body='' AND sender_name=''))
);
CREATE INDEX mail_senders ON campus.unknown_mail(school_id,sender,status);
-- When each mailbox was last read, and what went wrong.
CREATE TABLE campus.mail_checks (
  school_id text NOT NULL REFERENCES campus.schools,
  provider text NOT NULL CHECK(provider IN ('Gmail','Outlook')),
  checked timestamptz NOT NULL DEFAULT now(),
  problem text NOT NULL DEFAULT '' CHECK(length(problem)<=200),
  PRIMARY KEY(school_id,provider)
);
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['unknown_mail','mail_checks'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  -- A person limited to their own contacts does not see mail that belongs to nobody yet.
  EXECUTE format('CREATE POLICY lead_staff ON campus.%I TO campus_api
   USING (school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'',''Counsellor'']))
   WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'',''CRM Manager'',''Counsellor'']))',t);
 END LOOP;
END $$;
GRANT SELECT,DELETE,INSERT(school_id,provider,external_id,sender,sender_name,subject,body,received,status),
 UPDATE(status,lead,decided_by,sender_name,subject,body) ON campus.unknown_mail TO campus_api;
GRANT SELECT,INSERT(school_id,provider,checked,problem),UPDATE(checked,problem) ON campus.mail_checks TO campus_api;
