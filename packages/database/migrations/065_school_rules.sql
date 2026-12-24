-- The school's own admission numbers, more about each student, the logo, GST and class teacher rules.

-- What this school decided. Someone who has saved no profile yet gets the defaults.
ALTER TABLE campus.school_profiles
 ADD COLUMN gstin text NOT NULL DEFAULT '' CHECK(gstin='' OR gstin ~ '^[0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][1-9A-Z]Z[0-9A-Z]$'),
 ADD COLUMN own_admission_numbers boolean NOT NULL DEFAULT true,
 ADD COLUMN shared_class_teachers boolean NOT NULL DEFAULT false;
GRANT INSERT(gstin,own_admission_numbers,shared_class_teachers),
 UPDATE(gstin,own_admission_numbers,shared_class_teachers) ON campus.school_profiles TO campus_api;

CREATE TABLE campus.school_logos (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  id uuid NOT NULL,
  bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 300000),
  object_key text NOT NULL UNIQUE,
  actor text NOT NULL,
  CONSTRAINT own_object CHECK(starts_with(object_key,school_id||'/logos/'||id||'/')),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
ALTER TABLE campus.school_logos ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.school_logos FORCE ROW LEVEL SECURITY;
-- Families print report cards with it.
CREATE POLICY logo_read ON campus.school_logos FOR SELECT TO campus_api USING (school_id=campus.school_ctx());
CREATE POLICY logo_write ON campus.school_logos TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])))
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])));
GRANT SELECT,INSERT,UPDATE,DELETE ON campus.school_logos TO campus_api;
CREATE TRIGGER queue_object_deletion AFTER DELETE OR UPDATE OF object_key ON campus.school_logos
 FOR EACH ROW EXECUTE FUNCTION campus.queue_object_deletion();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.school_logos
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- Health details are for the office. The audit log says that a record changed, not what was in them.
CREATE OR REPLACE FUNCTION campus.audit_change() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 o jsonb; n jsonb; r jsonb; d jsonb := '{}'; k text; rid text;
BEGIN
 IF TG_OP <> 'INSERT' THEN o := to_jsonb(OLD); END IF;
 IF TG_OP <> 'DELETE' THEN n := to_jsonb(NEW); END IF;
 r := coalesce(n, o);
 FOR k IN SELECT jsonb_object_keys(r) LOOP
  CONTINUE WHEN k IN ('school_id','version','revision','updated','created','failed_logins','locked_until','totp_step')
   OR k ~ '(hash|secret|token|password|codes|medical)';
  CONTINUE WHEN TG_OP='UPDATE' AND (o->k) IS NOT DISTINCT FROM (n->k);
  CONTINUE WHEN TG_OP='INSERT' AND jsonb_typeof(n->k)='null';
  d := d || jsonb_build_object(k, CASE TG_OP
   WHEN 'UPDATE' THEN jsonb_build_array(left(o->>k,200), left(n->>k,200))
   WHEN 'INSERT' THEN to_jsonb(left(n->>k,200))
   ELSE to_jsonb(left(o->>k,200)) END);
 END LOOP;
 IF TG_OP='UPDATE' AND d='{}' THEN RETURN NULL; END IF;
 rid := coalesce(r->>'id', r->>'user_id', r->>'login',
  (SELECT string_agg(value,'/' ORDER BY key) FROM jsonb_each_text(r) WHERE key LIKE '%\_id' AND key<>'school_id'));
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record,detail)
 VALUES (r->>'school_id', campus.user_ctx(), 'Record',
  CASE TG_OP WHEN 'INSERT' THEN 'Created' WHEN 'UPDATE' THEN 'Changed' ELSE 'Deleted' END,
  TG_TABLE_NAME, left(rid,200), d);
 RETURN NULL;
END $$;

-- A number the school gave a student before using this app. TC- numbers are the app's own.
ALTER TABLE campus.students
 ADD COLUMN own_admission_no text CHECK(own_admission_no ~ '^[A-Z0-9][A-Z0-9/.-]{0,19}$' AND own_admission_no !~ '^TC-[0-9]+$'),
 ADD COLUMN gender text NOT NULL DEFAULT '' CHECK(gender IN ('','Female','Male','Other')),
 ADD COLUMN blood_group text NOT NULL DEFAULT '' CHECK(blood_group IN ('','A+','A-','B+','B-','AB+','AB-','O+','O-')),
 ADD COLUMN address text NOT NULL DEFAULT '' CHECK(length(address)<=300),
 ADD COLUMN category text NOT NULL DEFAULT '' CHECK(category IN ('','General','OBC','SC','ST','EWS','Other')),
 ADD COLUMN medical_notes text NOT NULL DEFAULT '' CHECK(length(medical_notes)<=500);
CREATE UNIQUE INDEX own_admission_numbers ON campus.students(school_id,own_admission_no);
GRANT SELECT(own_admission_no),UPDATE(own_admission_no,gender,blood_group,address,category,medical_notes)
 ON campus.students TO campus_api;
-- The rest is private, like the birth date.
CREATE FUNCTION campus.student_record_details(student uuid)
RETURNS TABLE(gender text, blood_group text, address text, category text, medical_notes text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.gender,s.blood_group,s.address,s.category,s.medical_notes FROM campus.students s
 WHERE s.school_id=campus.school_ctx() AND s.id=student AND (SELECT campus.student_records_manager())
$$;
REVOKE ALL ON FUNCTION campus.student_record_details(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.student_record_details(uuid) TO campus_api;

-- The admission number that people see. Without a search path, so that PostgreSQL can inline it.
CREATE FUNCTION campus.admission_label(number bigint, own text) RETURNS text LANGUAGE sql IMMUTABLE AS $$
 SELECT coalesce(own,'TC-'||lpad(number::text,greatest(4,length(number::text)),'0'))
$$;
REVOKE ALL ON FUNCTION campus.admission_label(bigint,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.admission_label(bigint,text) TO campus_api;
CREATE OR REPLACE FUNCTION campus.family_children() RETURNS TABLE(id uuid, name text, relationship text, "admissionNo" text,
 "enrolmentId" uuid, active boolean, year integer, grade integer, section text, "sectionId" uuid, roll integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,s.name,f.relationship,campus.admission_label(x.admission_no,s.own_admission_no),
  a.id,a.active,a.year,a.grade,c.name,c.id,p.roll
 FROM campus.family_students() f
 JOIN campus.students s ON s.school_id=campus.school_ctx() AND s.id=f.student_id
 JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
 JOIN LATERAL (SELECT * FROM campus.annual_enrolments e WHERE (e.school_id,e.student_id)=(s.school_id,s.id)
  ORDER BY e.active DESC,e.year DESC NULLS LAST,e.created DESC LIMIT 1) a ON true
 LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
 LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
$$;
CREATE OR REPLACE FUNCTION campus.returning_matches(app uuid)
RETURNS TABLE("studentId" uuid, "admissionNo" text, name text, grade integer, "leftOn" date, reason text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,campus.admission_label(x.admission_no,s.own_admission_no),s.name,
   (SELECT y.grade FROM campus.annual_enrolments y WHERE (y.school_id,y.student_id)=(s.school_id,s.id)
     ORDER BY y.active DESC,y.year DESC NULLS FIRST LIMIT 1),w.left_on,
   CASE WHEN upper(a.previous_admission)=campus.admission_label(x.admission_no,s.own_admission_no)
     OR ltrim(regexp_replace(a.previous_admission,'[^0-9]','','g'),'0')=x.admission_no::text THEN 'Admission number'
     WHEN lower(s.name)=lower(a.student) AND s.birth_date=a.birth_date THEN 'Name and birth date'
     ELSE 'Guardian phone' END
 FROM campus.applications a
 JOIN campus.students s ON s.school_id=a.school_id
 JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
 LEFT JOIN campus.student_withdrawals w ON (w.school_id,w.student_id)=(s.school_id,s.id)
 WHERE a.school_id=campus.school_ctx() AND a.id=app AND (SELECT campus.admissions_reader())
   AND (a.enquiry_id IS NULL OR x.enquiry_id<>a.enquiry_id)
   AND ((a.previous_admission<>'' AND (upper(a.previous_admission)=campus.admission_label(x.admission_no,s.own_admission_no)
         OR ltrim(regexp_replace(a.previous_admission,'[^0-9]','','g'),'0')=x.admission_no::text))
     OR (lower(s.name)=lower(a.student) AND s.birth_date=a.birth_date)
     OR (lower(split_part(s.name,' ',1))=lower(split_part(a.student,' ',1)) AND EXISTS(
       SELECT FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
       WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND g.phone=a.phone)))
 ORDER BY s.name LIMIT 5
$$;

-- GST. Prices include it, so a rate changes what the school keeps and never what a family pays.
DO $$
BEGIN
 IF EXISTS(SELECT FROM campus.accounts WHERE code='2400' OR lower(name)='gst payable') THEN
  RAISE EXCEPTION 'An account already uses code 2400 or the name GST payable. Rename it before upgrading.';
 END IF;
END $$;
CREATE FUNCTION campus.tax_accounts(target text) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 INSERT INTO campus.accounts(school_id,code,name,type,system) VALUES(target,'2400','GST payable','Liability',true);
$$;
REVOKE ALL ON FUNCTION campus.tax_accounts(text) FROM PUBLIC;
CREATE OR REPLACE FUNCTION campus.create_chart() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.create_school_accounts(NEW.id);
 PERFORM campus.payroll_accounts(NEW.id);
 PERFORM campus.supply_accounts(NEW.id);
 PERFORM campus.online_fee_accounts(NEW.id);
 PERFORM campus.shop_accounts(NEW.id);
 PERFORM campus.tax_accounts(NEW.id);
 RETURN NEW;
END $$;
SELECT campus.tax_accounts(id) FROM campus.schools;
ALTER TABLE campus.fee_plan_items ADD COLUMN gst smallint NOT NULL DEFAULT 0 CHECK(gst BETWEEN 0 AND 40);
ALTER TABLE campus.sale_products ADD COLUMN gst smallint NOT NULL DEFAULT 0 CHECK(gst BETWEEN 0 AND 40);
ALTER TABLE campus.service_groups ADD COLUMN gst smallint NOT NULL DEFAULT 0 CHECK(gst BETWEEN 0 AND 40);
GRANT INSERT(gst),UPDATE(gst) ON campus.sale_products,campus.service_groups TO campus_api;
-- The tax inside the amount, half of it CGST and half SGST.
ALTER TABLE campus.fee_bill_items ADD COLUMN gst smallint NOT NULL DEFAULT 0 CHECK(gst BETWEEN 0 AND 40),
 ADD COLUMN tax bigint NOT NULL DEFAULT 0 CHECK(tax>=0 AND tax<amount AND tax%2=0),
 ADD CONSTRAINT taxed_item CHECK(gst>0 OR tax=0);
