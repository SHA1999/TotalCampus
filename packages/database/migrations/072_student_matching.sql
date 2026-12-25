-- Tells children apart, and brings a parent's children together under one parent record.
-- A mobile number or a first name alone proves neither, so what is likely is asked, never decided here.

-- The words of a name, in order, without punctuation. Letters of every script are kept.
CREATE FUNCTION campus.name_words(name text) RETURNS text[]
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT coalesce(array_agg(w ORDER BY w),'{}') FROM regexp_split_to_table(
   lower(coalesce(name,'')),'[[:punct:][:space:]]+') w WHERE w<>''
$$;
CREATE FUNCTION campus.same_name(a text, b text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT campus.name_words(a)=campus.name_words(b) AND campus.name_words(a)<>'{}'
$$;
-- "Ravi" and "R. Verma" can both be Ravi Verma; Ravi Reddy can not.
CREATE FUNCTION campus.like_name(a text, b text) RETURNS boolean
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 WITH n AS (SELECT campus.name_words(a) AS x,campus.name_words(b) AS y),
 o AS (SELECT CASE WHEN cardinality(x)<=cardinality(y) THEN x ELSE y END AS few,
   CASE WHEN cardinality(x)<=cardinality(y) THEN y ELSE x END AS many FROM n)
 SELECT few && many AND EXISTS(SELECT FROM unnest(few) w WHERE length(w)>1 AND w=ANY(many))
  AND NOT EXISTS(SELECT FROM unnest(few) f WHERE NOT EXISTS(SELECT FROM unnest(many) m
   WHERE m=f OR (length(f)=1 AND left(m,1)=f) OR (length(m)=1 AND left(f,1)=m))) FROM o
$$;
REVOKE ALL ON FUNCTION campus.name_words(text),campus.same_name(text,text),campus.like_name(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.name_words(text),campus.same_name(text,text),campus.like_name(text,text) TO campus_api;

-- One parent, one record. A record that was joined into another keeps its history and points there.
ALTER TABLE campus.guardians ADD COLUMN merged_into uuid,
 ADD FOREIGN KEY(school_id,merged_into) REFERENCES campus.guardians, ADD CHECK(merged_into<>id);
CREATE INDEX guardian_phones ON campus.guardians(school_id,phone) WHERE phone<>'';
CREATE INDEX student_births ON campus.students(school_id,birth_date);

-- The parent whom staff picked for this number. The new student joins that parent's children.
ALTER TABLE campus.enquiries ADD COLUMN known_parent uuid,
 ADD FOREIGN KEY(school_id,known_parent) REFERENCES campus.guardians;
GRANT UPDATE(known_parent) ON campus.enquiries TO campus_api;

ALTER TABLE campus.onboardings
 -- The mobile number that the family proved with a code sent to it.
 ADD COLUMN phone_proved text,
 -- A child who left comes back under the student record they had.
 ADD COLUMN returning_student uuid,
 ADD FOREIGN KEY(school_id,returning_student) REFERENCES campus.students;
GRANT UPDATE(phone_proved,returning_student) ON campus.onboardings TO campus_api;
-- A child who comes back has a case for each time.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.onboardings'::regclass AND contype='u'
  AND pg_get_constraintdef(oid)='UNIQUE (school_id, student_id)';
 EXECUTE format('ALTER TABLE campus.onboardings DROP CONSTRAINT %I',c);
END $$;
CREATE INDEX onboarding_students ON campus.onboardings(school_id,student_id) WHERE student_id IS NOT NULL;

-- What staff are asked before a case is approved: is it the same child, is it the same parent.
CREATE TABLE campus.onboarding_matches (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  onboarding_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Student','Parent')),
  -- The other case, student or parent. A case keeps its row when it makes the student.
  target uuid NOT NULL,
  student_id uuid, case_id uuid, guardian_id uuid,
  phone text NOT NULL DEFAULT '',
  facts text[] NOT NULL,
  -- What was compared. An answer stands only while this stays the same.
  compared jsonb NOT NULL,
  answer text,
  answered_by text, answered timestamptz,
  note text NOT NULL DEFAULT '' CHECK(length(note)<=300),
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  UNIQUE(school_id,onboarding_id,kind,target,phone),
  FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings ON DELETE CASCADE,
  FOREIGN KEY(school_id,case_id) REFERENCES campus.onboardings ON DELETE CASCADE,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians,
  FOREIGN KEY(school_id,answered_by) REFERENCES campus.memberships,
  CHECK((kind='Parent')=(guardian_id IS NOT NULL)),
  CHECK(kind='Parent' OR num_nonnulls(student_id,case_id)>0),
  CHECK((answer IS NULL)=(answered_by IS NULL) AND (answer IS NULL)=(answered IS NULL)),
  CHECK(answer IS NULL OR (kind='Student' AND answer IN ('Different child','Same child'))
    OR (kind='Parent' AND answer IN ('Same parent','Same family','Not related')))
);
CREATE INDEX match_cases ON campus.onboarding_matches(school_id,case_id) WHERE case_id IS NOT NULL;
CREATE INDEX match_guardians ON campus.onboarding_matches(school_id,guardian_id) WHERE guardian_id IS NOT NULL;
ALTER TABLE campus.onboarding_matches ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.onboarding_matches FORCE ROW LEVEL SECURITY;
CREATE POLICY onboarding_staff ON campus.onboarding_matches TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()));
CREATE POLICY own_branches ON campus.onboarding_matches AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR EXISTS(SELECT FROM campus.onboardings x
  WHERE (x.school_id,x.id)=(onboarding_matches.school_id,onboarding_matches.onboarding_id)));
GRANT SELECT,DELETE,INSERT(school_id,onboarding_id,kind,target,student_id,case_id,guardian_id,phone,facts,compared,answer,
  answered_by,answered,note),UPDATE(student_id,case_id,facts,compared,answer,answered_by,answered,note)
 ON campus.onboarding_matches TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.onboarding_matches
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- People who admit families see that a child or parent is known at any branch, or the same child would be
-- added twice. They get a name, a class and a branch, never contact details or a birth date.
CREATE FUNCTION campus.matching_staff() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT campus.onboarding_staff() OR campus.student_records_manager() $$;
-- Where a student is, or was last.
CREATE FUNCTION campus.last_class(pupil uuid) RETURNS TABLE(grade integer, year integer, section text, branch text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.grade,a.year,coalesce(c.name,''),
  CASE WHEN (SELECT count(*) FROM campus.branches x WHERE x.school_id=a.school_id)>1 THEN b.name ELSE '' END
 FROM campus.annual_enrolments a JOIN campus.branches b ON (b.school_id,b.id)=(a.school_id,a.branch_id)
 LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
 LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
 WHERE a.school_id=campus.school_ctx() AND a.student_id=pupil AND (SELECT campus.matching_staff())
 ORDER BY a.active DESC,a.year DESC NULLS FIRST LIMIT 1
$$;

-- Students who may be this child: two strong facts have to agree. "mine" adds the open cases of other
-- families, once for each pair. Without it, only students are looked at.
CREATE FUNCTION campus.same_child(mine uuid, child text, birth date, phones text[])
RETURNS TABLE(student_id uuid, case_id uuid, name text, facts text[])
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH near AS (
  SELECT s.id FROM campus.students s WHERE s.school_id=campus.school_ctx() AND s.birth_date=birth
  UNION SELECT l.student_id FROM campus.guardians g
   JOIN campus.student_guardians l ON (l.school_id,l.guardian_id)=(g.school_id,g.id)
   WHERE g.school_id=campus.school_ctx() AND g.phone<>'' AND g.phone=ANY(phones)
 ), known AS (
  SELECT s.id AS student_id,(SELECT o.id FROM campus.onboardings o WHERE (o.school_id,o.student_id)=(s.school_id,s.id)
     ORDER BY o.created LIMIT 1) AS case_id,s.name,s.birth_date AS born,
   EXISTS(SELECT FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
     WHERE (l.school_id,l.student_id)=(s.school_id,s.id) AND g.phone<>'' AND g.phone=ANY(phones)) AS phone
  FROM campus.students s JOIN near n ON n.id=s.id WHERE s.school_id=campus.school_ctx()
  UNION ALL
  SELECT NULL,o.id,o.submitted->'student'->>'name',(o.submitted->'student'->>'birthDate')::date,
   EXISTS(SELECT FROM jsonb_array_elements(o.submitted->'guardians') g WHERE g->>'phone'=ANY(phones))
  FROM campus.onboardings o WHERE o.school_id=campus.school_ctx() AND mine IS NOT NULL AND o.id<>mine
   AND o.student_id IS NULL AND o.submitted IS NOT NULL AND o.state NOT IN ('Completed','Cancelled','Rejected')
   AND NOT EXISTS(SELECT FROM campus.onboarding_matches m
     WHERE (m.school_id,m.onboarding_id,m.case_id)=(o.school_id,o.id,mine))
 ), compared AS (
  SELECT k.*,campus.same_name(k.name,child) AS same,campus.like_name(k.name,child) AS alike,
   coalesce(k.born=birth,false) AS day FROM known k
 )
 SELECT c.student_id,c.case_id,c.name,array_remove(ARRAY[
   CASE WHEN c.same THEN 'Same name' WHEN c.alike THEN 'Similar name' ELSE 'Different name' END,
   CASE WHEN c.day THEN 'Same birth date' WHEN birth IS NULL OR c.born IS NULL THEN 'No birth date to compare'
     ELSE 'Different birth date' END,
   CASE WHEN c.phone THEN 'Same mobile number' ELSE 'Different mobile number' END],NULL)
 FROM compared c WHERE (SELECT campus.matching_staff())
  AND ((c.day AND c.phone) OR (c.same AND c.day) OR (c.alike AND c.phone))
 ORDER BY c.same DESC,c.day DESC,c.name LIMIT 20
$$;

-- The parents who use a number, with their children. The one whose name fits comes first.
CREATE FUNCTION campus.parents_by_phone(number text, who text)
RETURNS TABLE(id uuid, name text, alike boolean, login boolean, children jsonb)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT g.id,g.name,campus.like_name(g.name,who),
  EXISTS(SELECT FROM campus.portal_logins p WHERE (p.school_id,p.guardian_id)=(g.school_id,g.id)),
  coalesce((SELECT jsonb_agg(jsonb_build_object('id',s.id,'name',s.name,'number',coalesce(s.student_number,''),
    'relationship',l.relationship,'grade',k.grade,'section',k.section,'branch',k.branch,'left',w.left_on) ORDER BY s.name)
   FROM campus.student_guardians l JOIN campus.students s ON (s.school_id,s.id)=(l.school_id,l.student_id)
   LEFT JOIN LATERAL campus.last_class(s.id) k ON true
   LEFT JOIN campus.student_withdrawals w ON (w.school_id,w.student_id)=(s.school_id,s.id)
   WHERE (l.school_id,l.guardian_id)=(g.school_id,g.id) AND l.status<>'Revoked'),'[]')
 FROM campus.guardians g WHERE g.school_id=campus.school_ctx() AND g.phone<>'' AND g.phone=number
  AND g.merged_into IS NULL AND (SELECT campus.matching_staff()) ORDER BY 3 DESC,4 DESC,g.name,g.id LIMIT 20
$$;

-- Whom a question is about, in words that staff can compare.
CREATE FUNCTION campus.match_target(pupil uuid, other uuid)
RETURNS TABLE(name text, number text, reference text, grade integer, section text, branch text, "left" date, closed boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(s.name,o.submitted->'student'->>'name',o.student,''),coalesce(s.student_number,''),coalesce(o.reference,''),
  coalesce(k.grade,o.grade),coalesce(k.section,''),coalesce(k.branch,''),w.left_on,
  s.id IS NULL AND o.state IN ('Completed','Cancelled','Rejected')
 FROM (SELECT campus.school_ctx() AS school) x
 LEFT JOIN campus.onboardings o ON (o.school_id,o.id)=(x.school,other)
 LEFT JOIN campus.students s ON (s.school_id,s.id)=(x.school,coalesce(pupil,o.student_id))
 LEFT JOIN LATERAL campus.last_class(s.id) k ON true
 LEFT JOIN campus.student_withdrawals w ON (w.school_id,w.student_id)=(s.school_id,s.id)
 WHERE (SELECT campus.matching_staff())
$$;

-- Children who share a parent. Worked out from the parents, so there is no second list to keep right.
CREATE FUNCTION campus.siblings(pupil uuid)
RETURNS TABLE(id uuid, name text, number text, grade integer, section text, branch text, "left" date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,s.name,coalesce(s.student_number,''),k.grade,k.section,k.branch,w.left_on
 FROM campus.students s LEFT JOIN LATERAL campus.last_class(s.id) k ON true
 LEFT JOIN campus.student_withdrawals w ON (w.school_id,w.student_id)=(s.school_id,s.id)
 WHERE s.school_id=campus.school_ctx() AND s.id<>pupil AND (SELECT campus.matching_staff())
  AND s.id IN (SELECT b.student_id FROM campus.student_guardians a
   JOIN campus.student_guardians b ON (b.school_id,b.guardian_id)=(a.school_id,a.guardian_id)
   WHERE a.school_id=campus.school_ctx() AND a.student_id=pupil AND a.status<>'Revoked' AND b.status<>'Revoked')
 ORDER BY s.name LIMIT 20
$$;
REVOKE ALL ON FUNCTION campus.matching_staff(),campus.last_class(uuid),campus.same_child(uuid,text,date,text[]),
 campus.parents_by_phone(text,text),campus.match_target(uuid,uuid),campus.siblings(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.matching_staff(),campus.last_class(uuid),campus.same_child(uuid,text,date,text[]),
 campus.parents_by_phone(text,text),campus.match_target(uuid,uuid),campus.siblings(uuid) TO campus_api;

-- A new student joins the parent that staff confirmed. The number is compared again here, so that a
-- lead that was corrected afterwards never gives a child to somebody else's parent.
CREATE OR REPLACE FUNCTION campus.initialize_student_records(target_school text,target_enrolment uuid) RETURNS void
LANGUAGE sql SET search_path=pg_catalog AS $$
 WITH admissions AS MATERIALIZED (
   SELECT x.school_id,x.id AS origin_enrolment_id,gen_random_uuid() AS student_id,
     coalesce(k.id,gen_random_uuid()) AS guardian_id,k.id IS NOT NULL AS known,
     e.student,e.guardian,e.phone,coalesce(c.email,'') AS email,
     CASE WHEN e.profile->>'birthDate' ~ '^[0-9]{4}-[0-9]{2}-[0-9]{2}$'
       AND pg_input_is_valid(e.profile->>'birthDate','date') THEN
         CASE WHEN (e.profile->>'birthDate')::date<=current_date THEN (e.profile->>'birthDate')::date END
     END AS birth_date,
     coalesce(nullif(btrim(e.profile->>'relationship'),''),'Guardian') AS relationship
   FROM campus.enrolments x JOIN campus.enquiries e ON (e.school_id,e.id)=(x.school_id,x.enquiry_id)
   LEFT JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
   LEFT JOIN campus.guardians k ON (k.school_id,k.id)=(e.school_id,e.known_parent)
     AND k.phone=e.phone AND k.phone<>'' AND k.merged_into IS NULL
   WHERE (target_school IS NULL OR x.school_id=target_school)
     AND (target_enrolment IS NULL OR x.id=target_enrolment)
     AND NOT EXISTS(SELECT FROM campus.students s WHERE (s.school_id,s.origin_enrolment_id)=(x.school_id,x.id))
 ), pupils AS (
   INSERT INTO campus.students(school_id,id,origin_enrolment_id,name,birth_date)
   SELECT school_id,student_id,origin_enrolment_id,student,birth_date FROM admissions RETURNING school_id,id
 ), parents AS (
   INSERT INTO campus.guardians(school_id,id,name,phone,email)
   SELECT school_id,guardian_id,guardian,phone,email FROM admissions WHERE NOT known RETURNING school_id,id
 )
 INSERT INTO campus.student_guardians(school_id,student_id,guardian_id,relationship)
 SELECT a.school_id,a.student_id,a.guardian_id,a.relationship FROM admissions a
 JOIN pupils p ON (p.school_id,p.id)=(a.school_id,a.student_id)
 WHERE a.known OR EXISTS(SELECT FROM parents g WHERE (g.school_id,g.id)=(a.school_id,a.guardian_id))
$$;

-- The same rules for the earlier records shown on an online application.
DO $$
DECLARE body text; changed text;
BEGIN
 SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p WHERE p.pronamespace='campus'::regnamespace AND p.proname='returning_matches';
 changed := replace(replace(body,'lower(s.name)=lower(a.student)','campus.same_name(s.name,a.student)'),
  'lower(split_part(s.name,'' '',1))=lower(split_part(a.student,'' '',1))','(s.birth_date=a.birth_date OR campus.like_name(s.name,a.student))');
 IF position('split_part' in changed)>0 OR position('lower(s.name)' in changed)>0 OR changed=body THEN
  RAISE EXCEPTION 'Cannot update returning_matches'; END IF;
 EXECUTE changed;
END $$;

-- Joins a repeated record of one parent into the record that stays. Nothing is deleted, except a second sign-in link.
CREATE FUNCTION campus.join_guardians(kept uuid, gone uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE school text := campus.school_ctx(); a campus.guardians; b campus.guardians; extra text;
BEGIN
 IF NOT campus.student_records_manager()
  OR (campus.my_branches() IS NOT NULL AND NOT (campus.sees_guardian(kept) AND campus.sees_guardian(gone))) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 PERFORM FROM campus.guardians WHERE school_id=school AND id IN (kept,gone) ORDER BY id FOR UPDATE;
 SELECT * INTO a FROM campus.guardians WHERE school_id=school AND id=kept;
 SELECT * INTO b FROM campus.guardians WHERE school_id=school AND id=gone;
 IF a.id IS NULL OR b.id IS NULL OR kept=gone OR a.phone='' OR a.phone<>b.phone
  OR a.merged_into IS NOT NULL OR b.merged_into IS NOT NULL OR NOT campus.like_name(a.name,b.name) THEN
  RAISE EXCEPTION 'These records are not the same parent' USING ERRCODE='23514';
 END IF;
 -- A link that somebody revoked on either record stays revoked.
 INSERT INTO campus.student_guardians AS k(school_id,student_id,guardian_id,relationship,status)
  SELECT school_id,student_id,kept,relationship,status FROM campus.student_guardians WHERE school_id=school AND guardian_id=gone
  ON CONFLICT(school_id,student_id,guardian_id) DO UPDATE SET version=k.version+1,
   status=CASE WHEN 'Revoked' IN (k.status,excluded.status) THEN 'Revoked'
    WHEN 'Verified' IN (k.status,excluded.status) THEN 'Verified' ELSE k.status END;
 UPDATE campus.student_guardians SET status='Revoked',version=version+1 WHERE school_id=school AND guardian_id=gone AND status<>'Revoked';
 SELECT login INTO extra FROM campus.portal_logins WHERE school_id=school AND guardian_id=gone;
 IF extra IS NOT NULL THEN
  IF EXISTS(SELECT FROM campus.portal_logins WHERE school_id=school AND guardian_id=kept) THEN
   DELETE FROM campus.portal_logins WHERE school_id=school AND login=extra;
   UPDATE campus.memberships SET active=false,revision=revision+1 WHERE school_id=school AND user_id=extra
    AND profiles=ARRAY['Parent'];
  ELSE
   UPDATE campus.portal_logins SET guardian_id=kept WHERE school_id=school AND login=extra;
  END IF;
 END IF;
 UPDATE campus.family_threads SET guardian_id=kept WHERE school_id=school AND guardian_id=gone;
 INSERT INTO campus.notification_optouts(school_id,guardian_id,event,channel,actor)
  SELECT school_id,kept,event,channel,actor FROM campus.notification_optouts WHERE school_id=school AND guardian_id=gone
  ON CONFLICT DO NOTHING;
 IF NOT EXISTS(SELECT FROM campus.photos WHERE school_id=school AND guardian_id=kept) THEN
  UPDATE campus.photos SET guardian_id=kept WHERE school_id=school AND guardian_id=gone;
 END IF;
 UPDATE campus.enquiries SET known_parent=kept WHERE school_id=school AND known_parent=gone;
 DELETE FROM campus.onboarding_matches m WHERE m.school_id=school AND m.guardian_id=gone AND m.answer IS NULL;
 UPDATE campus.guardians SET merged_into=kept,version=version+1 WHERE school_id=school AND id=gone;
 UPDATE campus.guardians SET email=CASE WHEN email='' THEN b.email ELSE email END,version=version+1 WHERE school_id=school AND id=kept;
END $$;
REVOKE ALL ON FUNCTION campus.join_guardians(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.join_guardians(uuid,uuid) TO campus_api;

-- A child who left and comes back keeps their student record and numbers. The time away is kept here.
CREATE TABLE campus.student_returns (
  school_id text NOT NULL, id uuid NOT NULL DEFAULT gen_random_uuid(),
  student_id uuid NOT NULL,
  left_on date NOT NULL, reason text NOT NULL, conduct text NOT NULL,
  returned date NOT NULL,
  onboarding_id uuid,
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,onboarding_id) REFERENCES campus.onboardings,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX student_return_history ON campus.student_returns(school_id,student_id);
ALTER TABLE campus.student_returns ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.student_returns FORCE ROW LEVEL SECURITY;
CREATE POLICY records_read ON campus.student_returns FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));
CREATE POLICY own_branches ON campus.student_returns AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR student_id IN (SELECT campus.my_students()));
GRANT SELECT ON campus.student_returns TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.student_returns
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

DO $$
DECLARE c text;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='campus.annual_enrolments'::regclass AND contype='c'
   AND pg_get_constraintdef(oid) LIKE '%Promotion%' LOOP
  EXECUTE format('ALTER TABLE campus.annual_enrolments DROP CONSTRAINT %I',c);
 END LOOP;
END $$;
-- A readmission can wait for its section, and so for its year, as an admission does.
ALTER TABLE campus.annual_enrolments
 ADD CONSTRAINT annual_enrolments_kind_check CHECK(kind IN ('Admission','Promotion','Repeat','Readmission')),
 ADD CONSTRAINT annual_enrolments_origin_check CHECK(
  (kind='Admission' AND request_id IS NULL AND payload_hash IS NULL AND previous_id IS NULL AND actor IS NULL)
  OR (kind IN ('Promotion','Repeat','Readmission') AND request_id IS NOT NULL AND payload_hash IS NOT NULL
    AND previous_id IS NOT NULL AND previous_id<>id AND actor IS NOT NULL AND (year IS NOT NULL OR kind='Readmission')));
-- Only readmit_student below opens a closed year again, for a child who comes back in the same year and class.
CREATE OR REPLACE FUNCTION campus.freeze_annual_enrolment() RETURNS trigger
LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF NOT OLD.active AND NEW.active AND current_user<>'campus_api' AND to_jsonb(NEW)-'active'=to_jsonb(OLD)-'active' THEN
  RETURN NEW;
 END IF;
 IF NOT OLD.active OR (OLD.year IS NOT NULL AND NEW.year IS DISTINCT FROM OLD.year) THEN
  RAISE EXCEPTION 'This annual enrolment is already fixed' USING ERRCODE='23514';
 END IF;
 RETURN NEW;
END $$;

-- An earlier transfer certificate stays on record, and a later leaving can have its own.
ALTER TABLE campus.certificates ADD COLUMN returned boolean NOT NULL DEFAULT false;
DROP INDEX campus.one_transfer_certificate;
CREATE UNIQUE INDEX one_transfer_certificate ON campus.certificates(school_id,student_id)
 WHERE kind='Transfer' AND NOT cancelled AND NOT returned;

CREATE FUNCTION campus.readmit_student(admission uuid) RETURNS uuid
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE school text := campus.school_ctx(); o campus.onboardings; w campus.student_withdrawals;
 last campus.annual_enrolments; opened uuid;
BEGIN
 IF NOT campus.has_role(ARRAY['Admin']) THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 SELECT * INTO o FROM campus.onboardings WHERE school_id=school AND id=admission AND state='CreatingStudent' AND student_id IS NULL;
 SELECT * INTO w FROM campus.student_withdrawals WHERE school_id=school AND student_id=o.returning_student FOR UPDATE;
 SELECT * INTO last FROM campus.annual_enrolments WHERE school_id=school AND student_id=o.returning_student
  ORDER BY active DESC,year DESC NULLS FIRST LIMIT 1 FOR UPDATE;
 IF w.student_id IS NULL OR last.id IS NULL OR last.active OR last.year>o.year OR (last.year=o.year AND last.grade<>o.grade) THEN
  RAISE EXCEPTION 'This student cannot be readmitted by this case' USING ERRCODE='23514';
 END IF;
 IF last.year=o.year THEN
  UPDATE campus.annual_enrolments SET active=true WHERE school_id=school AND id=last.id;
  opened := last.id;
 ELSE
  INSERT INTO campus.annual_enrolments(school_id,student_id,year,grade,active,kind,request_id,payload_hash,previous_id,actor,branch_id)
   SELECT school,o.returning_student,(SELECT p.year FROM campus.academic_periods p WHERE p.school_id=school AND p.year=o.year),
    o.grade,true,'Readmission',o.id,'readmission',last.id,campus.user_ctx(),e.branch_id
   FROM campus.enquiries e WHERE e.school_id=school AND e.id=o.lead_id RETURNING id INTO opened;
 END IF;
 INSERT INTO campus.student_returns(school_id,student_id,left_on,reason,conduct,returned,onboarding_id,actor)
  VALUES(school,w.student_id,w.left_on,w.reason,w.conduct,(now() AT TIME ZONE 'Asia/Kolkata')::date,o.id,campus.user_ctx());
 DELETE FROM campus.student_withdrawals WHERE school_id=school AND student_id=w.student_id;
 UPDATE campus.certificates SET returned=true WHERE school_id=school AND student_id=w.student_id AND kind='Transfer' AND NOT cancelled;
 RETURN opened;
END $$;
REVOKE ALL ON FUNCTION campus.readmit_student(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.readmit_student(uuid) TO campus_api;
