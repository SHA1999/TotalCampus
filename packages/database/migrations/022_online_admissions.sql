-- Online applications, interview slots, certificates and withdrawals.
-- Families apply without signing in, so the public steps run through SECURITY DEFINER functions
-- that name the school explicitly and only touch the application tables.
CREATE FUNCTION campus.admissions_staff() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor']) $$;
CREATE FUNCTION campus.admissions_reader() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor','Viewer']) $$;
REVOKE ALL ON FUNCTION campus.admissions_staff(),campus.admissions_reader() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.admissions_staff(),campus.admissions_reader() TO campus_api;

-- One row per school. A missing row means applications are closed.
CREATE TABLE campus.admission_settings (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  open boolean NOT NULL DEFAULT false,
  year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  grades integer[] NOT NULL DEFAULT '{}' CHECK(grades <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]),
  -- Paise. Zero means no application fee.
  fee integer NOT NULL DEFAULT 0 CHECK(fee BETWEEN 0 AND 10000000),
  instructions text NOT NULL DEFAULT '' CHECK(length(instructions)<=1000),
  version integer NOT NULL DEFAULT 1
);

-- An interview or entrance test sitting.
CREATE TABLE campus.admission_slots (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Interview','Test')),
  starts timestamptz NOT NULL,
  place text NOT NULL CHECK(length(place) BETWEEN 2 AND 80),
  capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 200),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id)
);

CREATE TABLE campus.applications (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  -- Shown to the family as APP-<year>-<number>.
  number integer NOT NULL CHECK(number>0),
  year integer NOT NULL,
  student text NOT NULL CHECK(length(student) BETWEEN 2 AND 80),
  birth_date date NOT NULL,
  grade integer NOT NULL CHECK(grade BETWEEN 1 AND 12),
  guardian text NOT NULL CHECK(length(guardian) BETWEEN 2 AND 80),
  relationship text NOT NULL CHECK(length(relationship) BETWEEN 1 AND 40),
  phone text NOT NULL CHECK(phone ~ '^[6-9][0-9]{9}$'),
  email text NOT NULL DEFAULT '' CHECK(length(email)<=120),
  address text NOT NULL DEFAULT '' CHECK(length(address)<=300),
  previous_school text NOT NULL DEFAULT '' CHECK(length(previous_school)<=120),
  -- The admission number a returning student gave, as typed.
  previous_admission text NOT NULL DEFAULT '' CHECK(length(previous_admission)<=20),
  -- Document names and kinds only. Files arrive with the shared upload service.
  documents jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(documents)='array'),
  note text NOT NULL DEFAULT '' CHECK(length(note)<=500),
  status text NOT NULL DEFAULT 'Submitted' CHECK(status IN
    ('Submitted','Interview','Waitlisted','Offered','Accepted','Admitted','Declined','Rejected','Withdrawn')),
  fee_status text NOT NULL CHECK(fee_status IN ('Not required','Due','Paid','Waived')),
  fee_reference text NOT NULL DEFAULT '' CHECK(length(fee_reference)<=60),
  slot_id uuid,
  assessment text NOT NULL DEFAULT '' CHECK(length(assessment)<=500),
  offer_expires date,
  -- The enquiry that the existing admission flow turned into a student.
  enquiry_id uuid,
  code_hash text NOT NULL CHECK(code_hash ~ '^[0-9a-f]{64}$'),
  version integer NOT NULL DEFAULT 1,
  created timestamptz NOT NULL DEFAULT now(),
  updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,year,number),
  UNIQUE(school_id,enquiry_id),
  FOREIGN KEY(school_id,slot_id) REFERENCES campus.admission_slots,
  FOREIGN KEY(school_id,enquiry_id) REFERENCES campus.enquiries,
  CHECK((status='Admitted')=(enquiry_id IS NOT NULL)),
  CHECK(status<>'Offered' OR offer_expires IS NOT NULL)
);
CREATE INDEX application_queue ON campus.applications(school_id,status,grade,created);
CREATE INDEX application_slot ON campus.applications(school_id,slot_id) WHERE slot_id IS NOT NULL;

CREATE TABLE campus.application_events (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  application_id uuid NOT NULL,
  -- Empty when the family acted through the public form.
  actor text,
  action text NOT NULL CHECK(length(action) BETWEEN 1 AND 200),
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,application_id) REFERENCES campus.applications,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX application_history ON campus.application_events(school_id,application_id,created DESC);

-- A student who left the school. The annual enrolment closes in the same transaction.
CREATE TABLE campus.student_withdrawals (
  school_id text NOT NULL, student_id uuid NOT NULL,
  left_on date NOT NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 2 AND 200),
  conduct text NOT NULL DEFAULT 'Good' CHECK(length(conduct) BETWEEN 2 AND 60),
  actor text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,student_id),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

CREATE TABLE campus.certificates (
  school_id text NOT NULL, id uuid NOT NULL,
  student_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Bonafide','Transfer')),
  -- Numbered separately for each kind.
  number integer NOT NULL CHECK(number>0),
  purpose text NOT NULL DEFAULT '' CHECK(length(purpose)<=120),
  issued date NOT NULL,
  -- The facts printed on the certificate, frozen when it was issued.
  details jsonb NOT NULL CHECK(jsonb_typeof(details)='object'),
  actor text NOT NULL,
  cancelled boolean NOT NULL DEFAULT false,
  cancel_reason text NOT NULL DEFAULT '' CHECK(length(cancel_reason)<=200),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,kind,number),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(cancelled=(cancel_reason<>''))
);
-- A student holds one valid transfer certificate.
CREATE UNIQUE INDEX one_transfer_certificate ON campus.certificates(school_id,student_id)
 WHERE kind='Transfer' AND NOT cancelled;
CREATE INDEX student_certificates ON campus.certificates(school_id,student_id);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['admission_settings','admission_slots','applications','application_events',
   'student_withdrawals','certificates'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['admission_settings','admission_slots','applications','application_events'] LOOP
  EXECUTE format('CREATE POLICY admissions_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.admissions_reader()))',t);
  EXECUTE format('CREATE POLICY admissions_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.admissions_staff()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['admission_settings','admission_slots','applications'] LOOP
  EXECUTE format('CREATE POLICY admissions_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.admissions_staff()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.admissions_staff()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['student_withdrawals','certificates'] LOOP
  EXECUTE format('CREATE POLICY records_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()))',t);
  EXECUTE format('CREATE POLICY records_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()) AND actor=campus.user_ctx())',t);
 END LOOP;
END $$;
CREATE POLICY own_event ON campus.application_events AS RESTRICTIVE FOR INSERT TO campus_api
 WITH CHECK (actor=campus.user_ctx());
CREATE POLICY records_update ON campus.certificates FOR UPDATE TO campus_api USING (
  school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()) AND NOT cancelled)
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));

GRANT SELECT ON campus.admission_settings,campus.admission_slots,campus.application_events,
 campus.student_withdrawals,campus.certificates TO campus_api;
-- The access code hash never leaves the database.
GRANT SELECT(school_id,id,number,year,student,birth_date,grade,guardian,relationship,phone,email,address,
 previous_school,previous_admission,documents,note,status,fee_status,fee_reference,slot_id,assessment,
 offer_expires,enquiry_id,version,created,updated) ON campus.applications TO campus_api;
GRANT INSERT(school_id,open,year,grades,fee,instructions),UPDATE(open,year,grades,fee,instructions,version)
 ON campus.admission_settings TO campus_api;
GRANT INSERT(school_id,id,kind,starts,place,capacity,active),UPDATE(starts,place,capacity,active,version)
 ON campus.admission_slots TO campus_api;
GRANT UPDATE(status,fee_status,fee_reference,slot_id,assessment,offer_expires,enquiry_id,version,updated)
 ON campus.applications TO campus_api;
GRANT INSERT(school_id,application_id,actor,action) ON campus.application_events TO campus_api;
GRANT INSERT(school_id,student_id,left_on,reason,conduct,actor) ON campus.student_withdrawals TO campus_api;
GRANT INSERT(school_id,id,student_id,kind,number,purpose,issued,details,actor),
 UPDATE(cancelled,cancel_reason,version) ON campus.certificates TO campus_api;

-- What the public form shows. Nothing is returned for an unknown school.
CREATE FUNCTION campus.admission_form(target text)
RETURNS TABLE(school text, open boolean, year integer, grades integer[], fee integer, instructions text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.name,coalesce(a.open,false),coalesce(a.year,extract(year FROM now())::int),
   coalesce(a.grades,'{}'),coalesce(a.fee,0),coalesce(a.instructions,'')
 FROM campus.schools s LEFT JOIN campus.admission_settings a ON a.school_id=s.id WHERE s.id=target
$$;

-- Saves a family's application. The caller validates the fields and hashes the access code.
CREATE FUNCTION campus.submit_application(target text,app uuid,data jsonb,code text)
RETURNS TABLE(number integer, year integer, fee integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s campus.admission_settings; n integer;
BEGIN
 SELECT * INTO s FROM campus.admission_settings WHERE school_id=target;
 IF NOT coalesce(s.open,false) OR NOT ((data->>'grade')::int = ANY(s.grades)) THEN
  RAISE EXCEPTION 'Applications are closed for this class' USING ERRCODE='P0001';
 END IF;
 PERFORM pg_advisory_xact_lock(22,hashtext(target));
 IF EXISTS(SELECT FROM campus.applications a WHERE a.school_id=target AND a.year=s.year
   AND a.phone=data->>'phone' AND lower(a.student)=lower(data->>'student') AND a.birth_date=(data->>'birthDate')::date
   AND a.status NOT IN ('Declined','Rejected','Withdrawn')) THEN
  RAISE EXCEPTION 'This child already has an open application' USING ERRCODE='P0002';
 END IF;
 SELECT coalesce(max(a.number),0)+1 INTO n FROM campus.applications a WHERE a.school_id=target AND a.year=s.year;
 INSERT INTO campus.applications(school_id,id,number,year,student,birth_date,grade,guardian,relationship,phone,
   email,address,previous_school,previous_admission,documents,note,fee_status,code_hash)
 VALUES(target,app,n,s.year,data->>'student',(data->>'birthDate')::date,(data->>'grade')::int,data->>'guardian',
   data->>'relationship',data->>'phone',data->>'email',data->>'address',data->>'previousSchool',
   data->>'previousAdmission',data->'documents',data->>'note',
   CASE WHEN s.fee>0 THEN 'Due' ELSE 'Not required' END,code);
 INSERT INTO campus.application_events(school_id,application_id,action) VALUES(target,app,'Application submitted');
 RETURN QUERY SELECT n,s.year,s.fee;
END $$;

-- What a family sees after entering the reference and access code.
CREATE FUNCTION campus.application_status(target text,ref_year integer,ref_number integer,code text)
RETURNS TABLE(id uuid, student text, grade integer, status text, fee_status text, fee integer,
  slot_kind text, slot_starts timestamptz, slot_place text, offer_expires date, waitlist integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.id,a.student,a.grade,a.status,a.fee_status,coalesce(s.fee,0),t.kind,t.starts,t.place,a.offer_expires,
   CASE WHEN a.status='Waitlisted' THEN (SELECT count(*)::int FROM campus.applications w
     WHERE w.school_id=a.school_id AND w.year=a.year AND w.grade=a.grade AND w.status='Waitlisted'
       AND (w.created,w.id)<=(a.created,a.id)) END
 FROM campus.applications a
 LEFT JOIN campus.admission_settings s ON s.school_id=a.school_id
 LEFT JOIN campus.admission_slots t ON (t.school_id,t.id)=(a.school_id,a.slot_id)
 WHERE a.school_id=target AND a.year=ref_year AND a.number=ref_number AND a.code_hash=code
$$;

-- A family accepts or declines an offer, or withdraws an open application.
CREATE FUNCTION campus.answer_application(target text,ref_year integer,ref_number integer,code text,answer text)
RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE a campus.applications;
BEGIN
 SELECT * INTO a FROM campus.applications x WHERE x.school_id=target AND x.year=ref_year
   AND x.number=ref_number AND x.code_hash=code FOR UPDATE;
 IF a.id IS NULL THEN RAISE EXCEPTION 'Application not found' USING ERRCODE='P0003'; END IF;
 IF answer IN ('Accepted','Declined') AND (a.status<>'Offered'
   OR a.offer_expires<(now() AT TIME ZONE 'Asia/Kolkata')::date) THEN
  RAISE EXCEPTION 'There is no open offer to answer' USING ERRCODE='P0004';
 END IF;
 IF answer='Withdrawn' AND a.status NOT IN ('Submitted','Interview','Waitlisted','Offered','Accepted') THEN
  RAISE EXCEPTION 'This application can no longer be withdrawn' USING ERRCODE='P0004';
 END IF;
 IF answer NOT IN ('Accepted','Declined','Withdrawn') THEN RAISE EXCEPTION 'Unknown answer'; END IF;
 UPDATE campus.applications SET status=answer,version=version+1,updated=now()
  WHERE school_id=target AND id=a.id;
 INSERT INTO campus.application_events(school_id,application_id,action)
  VALUES(target,a.id,'Family '||lower(answer)||CASE WHEN answer='Withdrawn' THEN ' the application' ELSE ' the offer' END);
 RETURN answer;
END $$;

-- Possible earlier records of an applicant, for staff who cannot read the student register.
CREATE FUNCTION campus.returning_matches(app uuid)
RETURNS TABLE("studentId" uuid, "admissionNo" text, name text, grade integer, "leftOn" date, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,'TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0'),s.name,
   (SELECT y.grade FROM campus.annual_enrolments y WHERE (y.school_id,y.student_id)=(s.school_id,s.id)
     ORDER BY y.active DESC,y.year DESC NULLS FIRST LIMIT 1),w.left_on,
   CASE WHEN upper(a.previous_admission)='TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0')
     OR ltrim(regexp_replace(a.previous_admission,'[^0-9]','','g'),'0')=x.admission_no::text THEN 'Admission number'
     WHEN lower(s.name)=lower(a.student) AND s.birth_date=a.birth_date THEN 'Name and birth date'
     ELSE 'Guardian phone' END
 FROM campus.applications a
 JOIN campus.students s ON s.school_id=a.school_id
 JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
 LEFT JOIN campus.student_withdrawals w ON (w.school_id,w.student_id)=(s.school_id,s.id)
 WHERE a.school_id=campus.school_ctx() AND a.id=app AND (SELECT campus.admissions_reader())
   AND (a.enquiry_id IS NULL OR x.enquiry_id<>a.enquiry_id)
   AND ((a.previous_admission<>'' AND (upper(a.previous_admission)='TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0')
         OR ltrim(regexp_replace(a.previous_admission,'[^0-9]','','g'),'0')=x.admission_no::text))
     OR (lower(s.name)=lower(a.student) AND s.birth_date=a.birth_date)
     OR (lower(split_part(s.name,' ',1))=lower(split_part(a.student,' ',1)) AND EXISTS(
       SELECT FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
       WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND g.phone=a.phone)))
 ORDER BY s.name LIMIT 5
$$;

REVOKE ALL ON FUNCTION campus.admission_form(text),campus.submit_application(text,uuid,jsonb,text),
 campus.application_status(text,integer,integer,text),campus.answer_application(text,integer,integer,text,text),
 campus.returning_matches(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.admission_form(text),campus.submit_application(text,uuid,jsonb,text),
 campus.application_status(text,integer,integer,text),campus.answer_application(text,integer,integer,text,text),
 campus.returning_matches(uuid) TO campus_api;
