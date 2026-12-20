-- Automated admission and KYC onboarding, from a won deal to an active student.
-- Upstream references: Frappe CRM Deal (Won), Frappe Education Student Applicant and Enroll,
-- ERPNext Naming Series and advance allocation. See docs/admission-onboarding.md.

CREATE FUNCTION campus.onboarding_reader() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor','Viewer']) $$;
CREATE FUNCTION campus.onboarding_staff() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor']) $$;
CREATE FUNCTION campus.onboarding_manager() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager']) $$;
REVOKE ALL ON FUNCTION campus.onboarding_reader(),campus.onboarding_staff(),campus.onboarding_manager() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.onboarding_reader(),campus.onboarding_staff(),campus.onboarding_manager() TO campus_api;

-- One row per school. A missing row means the defaults.
CREATE TABLE campus.onboarding_settings (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  -- Student IDs look like SCH-2027-000001.
  id_prefix text NOT NULL DEFAULT 'SCH' CHECK(id_prefix ~ '^[A-Z][A-Z0-9]{1,7}$'),
  id_digits integer NOT NULL DEFAULT 6 CHECK(id_digits BETWEEN 4 AND 9),
  -- Case references look like ADM-2027-000014.
  reference_prefix text NOT NULL DEFAULT 'ADM' CHECK(reference_prefix ~ '^[A-Z][A-Z0-9]{1,7}$'),
  link_days integer NOT NULL DEFAULT 14 CHECK(link_days BETWEEN 1 AND 60),
  reminder_days integer[] NOT NULL DEFAULT '{2,5}' CHECK(cardinality(reminder_days)<=5 AND 0<ALL(reminder_days)),
  payment_days integer NOT NULL DEFAULT 7 CHECK(payment_days BETWEEN 1 AND 30),
  identity_code boolean NOT NULL DEFAULT true,
  always_review boolean NOT NULL DEFAULT false,
  -- A counsellor may grant up to this concession in paise. Managers may grant more.
  concession_limit bigint NOT NULL DEFAULT 0 CHECK(concession_limit>=0),
  retention_days integer NOT NULL DEFAULT 180 CHECK(retention_days BETWEEN 30 AND 3650),
  document_retention_days integer NOT NULL DEFAULT 365 CHECK(document_retention_days BETWEEN 30 AND 3650),
  consent_text text NOT NULL DEFAULT 'I confirm that the details and documents are correct and that I am the child''s parent or legal guardian. I agree that the school may store and check them to process this admission, and keep them with the student record if the child is admitted.'
    CHECK(length(consent_text) BETWEEN 20 AND 2000),
  consent_version integer NOT NULL DEFAULT 1 CHECK(consent_version>0),
  version integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

-- Which documents a family must provide, for which year, classes and kind of admission.
CREATE TABLE campus.document_requirements (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  description text NOT NULL DEFAULT '' CHECK(length(description)<=300),
  mandatory boolean NOT NULL DEFAULT true,
  formats text[] NOT NULL DEFAULT '{pdf,jpg,png}' CHECK(cardinality(formats)>0 AND formats <@ ARRAY['pdf','jpg','png']),
  max_bytes integer NOT NULL DEFAULT 5000000 CHECK(max_bytes BETWEEN 10000 AND 5000000),
  needs_expiry boolean NOT NULL DEFAULT false,
  -- Provider checks go to the configured verification provider.
  verification text NOT NULL DEFAULT 'Manual' CHECK(verification IN ('Auto','Manual','Provider')),
  -- Empty or NULL means every year, class or kind.
  year integer CHECK(year BETWEEN 2000 AND 2100),
  grades integer[] NOT NULL DEFAULT '{}' CHECK(grades <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]),
  admission_type text CHECK(admission_type IN ('New','Transfer','Returning')),
  position integer NOT NULL DEFAULT 1 CHECK(position BETWEEN 1 AND 99),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id)
);
CREATE UNIQUE INDEX requirement_names ON campus.document_requirements(school_id,lower(name)) WHERE active;

-- Locked counters. Taking a number serialises concurrent admissions for one prefix and year.
CREATE TABLE campus.student_id_counters (
  school_id text NOT NULL REFERENCES campus.schools,
  prefix text NOT NULL, year integer NOT NULL,
  last bigint NOT NULL DEFAULT 0 CHECK(last>=0),
  PRIMARY KEY(school_id,prefix,year)
);
CREATE TABLE campus.reference_counters (
  school_id text NOT NULL REFERENCES campus.schools,
  prefix text NOT NULL, year integer NOT NULL,
  last bigint NOT NULL DEFAULT 0 CHECK(last>=0),
  PRIMARY KEY(school_id,prefix,year)
);

-- The permanent, human-readable Student ID. The UUID stays the key every table uses.
ALTER TABLE campus.students ADD COLUMN student_number text CHECK(student_number ~ '^[A-Z][A-Z0-9]{1,7}-[0-9]{4}-[0-9]{4,9}$');
CREATE UNIQUE INDEX student_numbers ON campus.students(school_id,student_number) WHERE student_number IS NOT NULL;
CREATE FUNCTION campus.keep_student_number() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF OLD.student_number IS NOT NULL AND NEW.student_number IS DISTINCT FROM OLD.student_number THEN
  RAISE EXCEPTION 'A Student ID never changes' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER keep_student_number BEFORE UPDATE ON campus.students
 FOR EACH ROW EXECUTE FUNCTION campus.keep_student_number();
GRANT SELECT(student_number),UPDATE(student_number) ON campus.students TO campus_api;

-- Takes the next number for a prefix and year. Runs as the definer so that the counter table stays private.
CREATE FUNCTION campus.next_number(kind text,pre text,for_year integer) RETURNS bigint
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n bigint;
BEGIN
 IF campus.school_ctx() IS NULL OR NOT campus.onboarding_staff() THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF kind='student' THEN
  INSERT INTO campus.student_id_counters AS c(school_id,prefix,year,last) VALUES(campus.school_ctx(),pre,for_year,1)
  ON CONFLICT(school_id,prefix,year) DO UPDATE SET last=c.last+1 RETURNING last INTO n;
 ELSIF kind='reference' THEN
  INSERT INTO campus.reference_counters AS c(school_id,prefix,year,last) VALUES(campus.school_ctx(),pre,for_year,1)
  ON CONFLICT(school_id,prefix,year) DO UPDATE SET last=c.last+1 RETURNING last INTO n;
 ELSE
  RAISE EXCEPTION 'Unknown counter' USING ERRCODE='22023';
 END IF;
 RETURN n;
END $$;
-- What the next Student ID will be, without taking it.
CREATE FUNCTION campus.peek_number(kind text,pre text,for_year integer) RETURNS bigint
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT last FROM campus.student_id_counters WHERE kind='student' AND school_id=campus.school_ctx()
   AND prefix=pre AND year=for_year),(SELECT last FROM campus.reference_counters WHERE kind='reference'
   AND school_id=campus.school_ctx() AND prefix=pre AND year=for_year),0)+1
 WHERE campus.onboarding_reader()
$$;
REVOKE ALL ON FUNCTION campus.next_number(text,text,integer),campus.peek_number(text,text,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.next_number(text,text,integer),campus.peek_number(text,text,integer) TO campus_api;

-- One onboarding case per lead. It plays the role of Frappe Education's Student Applicant.
CREATE TABLE campus.onboardings (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  reference text NOT NULL CHECK(reference ~ '^[A-Z][A-Z0-9]{1,7}-[0-9]{4}-[0-9]{6}$'),
  lead_id uuid NOT NULL,
  application_id uuid,
  year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  grade integer NOT NULL CHECK(grade BETWEEN 1 AND 12),
  admission_type text NOT NULL DEFAULT 'New' CHECK(admission_type IN ('New','Transfer','Returning')),
  -- Copied from the CRM when the case starts, so later lead edits do not change it silently.
  student text NOT NULL CHECK(length(student) BETWEEN 2 AND 80),
  guardian text NOT NULL CHECK(length(guardian) BETWEEN 2 AND 80),
  phone text NOT NULL CHECK(phone ~ '^[6-9][0-9]{9}$'),
  email text NOT NULL DEFAULT '' CHECK(length(email)<=120),
  prefill jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(prefill)='object'),
  -- What the family has typed so far, and what it sent.
  draft jsonb NOT NULL DEFAULT '{}' CHECK(jsonb_typeof(draft)='object' AND pg_column_size(draft)<=32768),
  submitted jsonb CHECK(jsonb_typeof(submitted)='object' AND pg_column_size(submitted)<=32768),
  round integer NOT NULL DEFAULT 0 CHECK(round>=0),
  -- Sealed with the media key; only the last four digits are readable.
  identity_sealed bytea,
  identity_last4 text CHECK(identity_last4 ~ '^[0-9A-Z]{4}$'),
  consent_version integer, consented timestamptz, consent_by text CHECK(length(consent_by)<=80),
  -- The link token is an HMAC of the school, case, version and expiry. Nothing secret is stored.
  link_version integer NOT NULL DEFAULT 1 CHECK(link_version>0),
  link_expires timestamptz NOT NULL,
  code_hash text CHECK(code_hash ~ '^[0-9a-f]{64}$'),
  code_expires timestamptz,
  code_attempts integer NOT NULL DEFAULT 0 CHECK(code_attempts>=0),
  codes_sent integer NOT NULL DEFAULT 0 CHECK(codes_sent>=0),
  verified_link integer,
  opened timestamptz,
  state text NOT NULL DEFAULT 'Invited',
  -- Fee: the quote, any concession and what is left to pay, in paise.
  fee_quote jsonb CHECK(jsonb_typeof(fee_quote)='object'),
  concession bigint NOT NULL DEFAULT 0 CHECK(concession>=0),
  concession_reason text NOT NULL DEFAULT '' CHECK(length(concession_reason)<=200),
  fee_net bigint CHECK(fee_net>=0),
  payment_order_id uuid,
  -- The result.
  student_id uuid,
  student_number text,
  admission_no bigint,
  id_card jsonb CHECK(jsonb_typeof(id_card)='object'),
  completed timestamptz,
  ended text NOT NULL DEFAULT '' CHECK(length(ended)<=200),
  version integer NOT NULL DEFAULT 1,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,reference), UNIQUE(school_id,lead_id), UNIQUE(school_id,student_id),
  FOREIGN KEY(school_id,lead_id) REFERENCES campus.enquiries,
  FOREIGN KEY(school_id,application_id) REFERENCES campus.applications,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,payment_order_id) REFERENCES campus.payment_orders,
  CHECK(concession=0 OR concession_reason<>'')
);
CREATE INDEX onboarding_queue ON campus.onboardings(school_id,state,updated DESC);

CREATE TABLE campus.onboarding_documents (
  school_id text NOT NULL, id uuid NOT NULL,
  onboarding_id uuid NOT NULL,
  requirement_id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 160),
  kind text NOT NULL CHECK(kind IN ('application/pdf','image/jpeg','image/png')),
  bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 5000000),
  sha256 text NOT NULL CHECK(sha256 ~ '^[0-9a-f]{64}$'),
  -- Sealed bytes. Cleared after the retention period; the hash and the outcome stay.
  payload bytea,
  expires_on date,
  round integer NOT NULL,
  status text NOT NULL DEFAULT 'Submitted' CHECK(status IN ('Submitted','Verified','Rejected','Correction requested','Superseded')),
  reason text NOT NULL DEFAULT '' CHECK(length(reason)<=300),
  checks jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(checks)='array'),
  reviewer text, reviewed timestamptz,
  uploaded timestamptz NOT NULL DEFAULT now(),
  purged timestamptz,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings ON DELETE CASCADE,
  FOREIGN KEY(school_id,requirement_id) REFERENCES campus.document_requirements,
  FOREIGN KEY(school_id,reviewer) REFERENCES campus.memberships,
  CHECK(status NOT IN ('Rejected','Correction requested') OR reason<>''),
  CHECK((payload IS NULL)=(purged IS NOT NULL))
);
-- One current upload per requirement.
CREATE UNIQUE INDEX current_document ON campus.onboarding_documents(school_id,onboarding_id,requirement_id)
 WHERE status<>'Superseded';

CREATE TABLE campus.onboarding_checks (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL,
  round integer NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Completeness','Format','Expiry','Consistency','Duplicate student','Provider')),
  document_id uuid,
  result text NOT NULL CHECK(result IN ('Pass','Fail','Review')),
  detail text NOT NULL CHECK(length(detail) BETWEEN 1 AND 300),
  -- Staff can resolve a Fail or Review with a note, for example a known sibling.
  resolved_by text, resolution text NOT NULL DEFAULT '' CHECK(length(resolution)<=300),
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings ON DELETE CASCADE,
  FOREIGN KEY(school_id,resolved_by) REFERENCES campus.memberships,
  CHECK((resolved_by IS NULL)=(resolution=''))
);
CREATE INDEX onboarding_check_rounds ON campus.onboarding_checks(school_id,onboarding_id,round);

-- Messages to the family. The body holds {link} placeholders, rendered when sent.
CREATE TABLE campus.onboarding_messages (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL,
  -- One message per cause, so a retried job never queues twice.
  key text NOT NULL CHECK(length(key) BETWEEN 3 AND 120),
  purpose text NOT NULL CHECK(purpose IN ('Invitation','Reminder','Corrections','Payment','Payment failed','Confirmation','Cancelled')),
  channel text NOT NULL CHECK(channel IN ('Email','SMS','WhatsApp')),
  destination text NOT NULL CHECK(length(destination) BETWEEN 3 AND 120),
  subject text NOT NULL CHECK(length(subject) BETWEEN 3 AND 160),
  body text NOT NULL CHECK(length(body) BETWEEN 3 AND 2000),
  status text NOT NULL DEFAULT 'Queued' CHECK(status IN ('Queued','Sending','Sent','Skipped','Review')),
  detail text NOT NULL DEFAULT '' CHECK(length(detail)<=200),
  external_id text,
  created timestamptz NOT NULL DEFAULT now(), updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,onboarding_id,key,channel),
  FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings ON DELETE CASCADE
);
CREATE INDEX queued_onboarding_messages ON campus.onboarding_messages(school_id,created) WHERE status='Queued';

-- One-time activation of a new Student sign-in. Only the hash is kept.
CREATE TABLE campus.account_activations (
  school_id text NOT NULL, login text NOT NULL,
  token_hash text NOT NULL CHECK(token_hash ~ '^[0-9a-f]{64}$'),
  onboarding_id uuid,
  expires timestamptz NOT NULL,
  used timestamptz,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,login), UNIQUE(token_hash),
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings ON DELETE SET NULL
);

-- Onboarding payments are held as an advance until the student exists, so they need no bill.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.payment_orders'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%jsonb_array_length(allocations)%';
 EXECUTE format('ALTER TABLE campus.payment_orders DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.payment_orders ADD COLUMN onboarding_id uuid,
 ADD COLUMN expires timestamptz,
 ADD FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings,
 ADD CONSTRAINT order_allocations CHECK(jsonb_typeof(allocations)='array' AND jsonb_array_length(allocations)<=20
   AND (jsonb_array_length(allocations)>0 OR onboarding_id IS NOT NULL));
CREATE INDEX onboarding_orders ON campus.payment_orders(school_id,onboarding_id) WHERE onboarding_id IS NOT NULL;
-- At most one open order per case.
CREATE UNIQUE INDEX one_open_onboarding_order ON campus.payment_orders(school_id,onboarding_id)
 WHERE onboarding_id IS NOT NULL AND status='Created';
GRANT INSERT(onboarding_id,expires) ON campus.payment_orders TO campus_api;
-- An advance applied to the admission bill once the student exists.
ALTER TABLE campus.fee_receipts ADD COLUMN advance_applied bigint NOT NULL DEFAULT 0 CHECK(advance_applied>=0),
 ADD CONSTRAINT advance_use CHECK(advance_applied+advance_refunded<=advance);
GRANT UPDATE(advance_applied) ON campus.fee_receipts TO campus_api;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['onboarding_settings','document_requirements','student_id_counters','reference_counters',
   'onboardings','onboarding_documents','onboarding_checks','onboarding_messages','account_activations'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['onboarding_settings','document_requirements','onboardings','onboarding_checks','onboarding_messages'] LOOP
  EXECUTE format('CREATE POLICY onboarding_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.onboarding_reader()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['onboardings','onboarding_checks','onboarding_messages','onboarding_documents'] LOOP
  EXECUTE format('CREATE POLICY onboarding_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()))',t);
  EXECUTE format('CREATE POLICY onboarding_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['onboarding_settings','document_requirements'] LOOP
  EXECUTE format('CREATE POLICY settings_write ON campus.%I TO campus_api USING (
    school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'']))
    WITH CHECK (school_id=campus.school_ctx() AND campus.has_role(ARRAY[''Admin'',''CRM Admin'']))',t);
 END LOOP;
END $$;
-- Documents are for the people who decide them, not for viewers.
CREATE POLICY onboarding_read ON campus.onboarding_documents FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()));
CREATE POLICY activation_access ON campus.account_activations TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()));

GRANT SELECT ON campus.onboarding_settings,campus.document_requirements,campus.onboardings,campus.onboarding_documents,
 campus.onboarding_checks,campus.onboarding_messages TO campus_api;
GRANT INSERT(school_id,id_prefix,id_digits,reference_prefix,link_days,reminder_days,payment_days,identity_code,
 always_review,concession_limit,retention_days,document_retention_days,consent_text,consent_version,actor),
 UPDATE(id_prefix,id_digits,reference_prefix,link_days,reminder_days,payment_days,identity_code,always_review,
 concession_limit,retention_days,document_retention_days,consent_text,consent_version,version,actor)
 ON campus.onboarding_settings TO campus_api;
GRANT INSERT(school_id,id,name,description,mandatory,formats,max_bytes,needs_expiry,verification,year,grades,
 admission_type,position,active),
 UPDATE(name,description,mandatory,formats,max_bytes,needs_expiry,verification,year,grades,admission_type,position,
 active,version) ON campus.document_requirements TO campus_api;
GRANT INSERT(school_id,id,reference,lead_id,application_id,year,grade,admission_type,student,guardian,phone,email,
 prefill,link_expires,state),
 UPDATE(admission_type,prefill,draft,submitted,round,identity_sealed,identity_last4,consent_version,consented,consent_by,
 link_version,link_expires,code_hash,code_expires,code_attempts,codes_sent,verified_link,opened,state,fee_quote,
 concession,concession_reason,fee_net,payment_order_id,student_id,student_number,admission_no,id_card,completed,ended,
 version,updated) ON campus.onboardings TO campus_api;
GRANT INSERT(school_id,id,onboarding_id,requirement_id,name,kind,bytes,sha256,payload,expires_on,round,checks),
 UPDATE(status,reason,checks,reviewer,reviewed,payload,purged,version) ON campus.onboarding_documents TO campus_api;
GRANT INSERT(school_id,onboarding_id,round,kind,document_id,result,detail),UPDATE(resolved_by,resolution)
 ON campus.onboarding_checks TO campus_api;
GRANT INSERT(school_id,onboarding_id,key,purpose,channel,destination,subject,body),
 UPDATE(status,detail,external_id,updated) ON campus.onboarding_messages TO campus_api;
GRANT SELECT,INSERT(school_id,login,token_hash,onboarding_id,expires,created),UPDATE(used,token_hash,created,expires) ON campus.account_activations TO campus_api;

-- A deal moving to Won starts onboarding for its lead.
CREATE FUNCTION campus.deal_won() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.stage='Won' AND (TG_OP='INSERT' OR OLD.stage IS DISTINCT FROM 'Won') THEN
  PERFORM campus.raise_workflow_event(NEW.school_id,'student-onboarding','lead.won',NEW.lead,
    jsonb_build_object('lead',NEW.lead,'deal',NEW.id),'lead.won:'||NEW.lead);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.deal_won() FROM PUBLIC;
CREATE TRIGGER deal_won AFTER INSERT OR UPDATE OF stage ON campus.deals
 FOR EACH ROW EXECUTE FUNCTION campus.deal_won();

-- Gateway outcomes reach the onboarding workflow in the same transaction that records them.
CREATE FUNCTION campus.onboarding_payment() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.onboarding_id IS NULL OR NEW.status IS NOT DISTINCT FROM OLD.status THEN RETURN NULL; END IF;
 IF NEW.status='Paid' THEN
  PERFORM campus.raise_workflow_event(NEW.school_id,'student-onboarding','payment.captured',NEW.onboarding_id,
    jsonb_build_object('order',NEW.id,'amount',NEW.amount,'payment',NEW.gateway_payment),'paid:'||NEW.id);
 ELSIF NEW.status='Failed' AND NEW.note<>'Order expired' THEN
  PERFORM campus.raise_workflow_event(NEW.school_id,'student-onboarding','payment.failed',NEW.onboarding_id,
    jsonb_build_object('order',NEW.id,'reason',left(NEW.note,120)),'failed:'||NEW.id);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.onboarding_payment() FROM PUBLIC;
CREATE TRIGGER onboarding_payment AFTER UPDATE OF status ON campus.payment_orders
 FOR EACH ROW EXECUTE FUNCTION campus.onboarding_payment();
CREATE FUNCTION campus.onboarding_refund() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE o campus.payment_orders;
BEGIN
 SELECT * INTO o FROM campus.payment_orders WHERE school_id=NEW.school_id AND id=NEW.order_id;
 IF o.onboarding_id IS NOT NULL AND NEW.status<>'Failed' THEN
  PERFORM campus.raise_workflow_event(NEW.school_id,'student-onboarding','payment.refunded',o.onboarding_id,
    jsonb_build_object('order',o.id,'amount',NEW.amount),'refund:'||NEW.id);
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.onboarding_refund() FROM PUBLIC;
CREATE TRIGGER onboarding_refund AFTER INSERT ON campus.payment_refunds
 FOR EACH ROW EXECUTE FUNCTION campus.onboarding_refund();

-- Viewing a document is recorded in the audit log, as a read by the person in context.
CREATE FUNCTION campus.audit_document_view(document uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.school_ctx() IS NULL OR campus.user_ctx() IS NULL OR NOT campus.onboarding_staff() THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record)
 VALUES(campus.school_ctx(),campus.user_ctx(),'Record','Viewed','onboarding_documents',document::text);
END $$;
REVOKE ALL ON FUNCTION campus.audit_document_view(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.audit_document_view(uuid) TO campus_api;

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['onboarding_settings','document_requirements','account_activations'] LOOP
  EXECUTE format('CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.%I
   FOR EACH ROW EXECUTE FUNCTION campus.audit_change()', t);
 END LOOP;
END $$;
