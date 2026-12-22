-- Profile photos. One person can appear as a lead, a student, a sign-in and a staff record, so a photo is
-- stored once and found through every record that is the same person now.
CREATE TABLE campus.photos (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  login text, student_id uuid, guardian_id uuid, employee_id uuid, lead uuid, contact_id uuid,
  subject text NOT NULL GENERATED ALWAYS AS (CASE WHEN login IS NOT NULL THEN 'login:'||login
    WHEN student_id IS NOT NULL THEN 'student:'||student_id::text
    WHEN guardian_id IS NOT NULL THEN 'guardian:'||guardian_id::text
    WHEN employee_id IS NOT NULL THEN 'employee:'||employee_id::text
    WHEN lead IS NOT NULL THEN 'lead:'||lead::text ELSE 'contact:'||contact_id::text END) STORED,
  bytes integer NOT NULL CHECK(bytes BETWEEN 1 AND 300000),
  object_key text NOT NULL UNIQUE,
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,subject),
  CHECK(num_nonnulls(login,student_id,guardian_id,employee_id,lead,contact_id)=1),
  CONSTRAINT own_object CHECK(starts_with(object_key,school_id||'/photos/'||id||'/')),
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships ON DELETE CASCADE,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students ON DELETE CASCADE,
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians ON DELETE CASCADE,
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees ON DELETE CASCADE,
  FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries ON DELETE CASCADE,
  FOREIGN KEY(school_id,contact_id) REFERENCES campus.contacts ON DELETE CASCADE,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
-- The API has no direct access to this table. The functions below decide who sees and changes a photo.
ALTER TABLE campus.photos ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.photos FORCE ROW LEVEL SECURITY;
CREATE TRIGGER queue_object_deletion AFTER DELETE OR UPDATE OF object_key ON campus.photos
 FOR EACH ROW EXECUTE FUNCTION campus.queue_object_deletion();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.photos
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- The person behind a record: a family sign-in is its student or guardian, a staff record with a sign-in is
-- that sign-in, an admitted lead is its student, and that lead's contact is the matching guardian.
CREATE FUNCTION campus.photo_person(subject text) RETURNS text
LANGUAGE plpgsql STABLE SET search_path=pg_catalog AS $$
DECLARE
 school text := campus.school_ctx(); kind text := split_part(subject,':',1); ref text := split_part(subject,':',2);
 found text;
BEGIN
 IF kind='employee' THEN
  SELECT e.login INTO found FROM campus.employees e WHERE e.school_id=school AND e.id=ref::uuid;
  IF found IS NULL THEN RETURN subject; END IF;
  kind := 'login'; ref := found;
 END IF;
 IF kind='login' THEN
  SELECT coalesce('student:'||p.student_id,'guardian:'||p.guardian_id) INTO found
   FROM campus.portal_logins p WHERE p.school_id=school AND p.login=ref;
  RETURN coalesce(found,'login:'||ref);
 ELSIF kind='lead' THEN
  SELECT 'student:'||s.id INTO found FROM campus.enrolments x
   JOIN campus.students s ON (s.school_id,s.origin_enrolment_id)=(x.school_id,x.id)
   WHERE x.school_id=school AND x.enquiry_id=ref::uuid;
 ELSIF kind='contact' THEN
  SELECT 'guardian:'||g.id INTO found FROM campus.contacts c
   JOIN campus.enrolments x ON (x.school_id,x.enquiry_id)=(c.school_id,c.lead)
   JOIN campus.students s ON (s.school_id,s.origin_enrolment_id)=(x.school_id,x.id)
   JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(s.school_id,s.id)
   JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
   WHERE c.school_id=school AND c.id=ref::uuid AND l.status<>'Revoked'
    AND (lower(g.name)=lower(c.name) OR (g.phone<>'' AND g.phone=c.phone))
   ORDER BY lower(g.name)=lower(c.name) DESC,g.phone=c.phone DESC,g.id LIMIT 1;
 END IF;
 RETURN coalesce(found,subject);
END $$;

-- Every record this member may see with a photo, as kind:id and the photo to show.
CREATE FUNCTION campus.photo_links(only_photo uuid DEFAULT NULL) RETURNS TABLE(key text, photo uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH me AS MATERIALIZED (
  SELECT m.school_id AS school,m.user_id AS login,campus.photo_person('login:'||m.user_id) AS person,
   r.roles && ARRAY['Admin','ERP Admin','Education User','Accounts User','Accounts Manager','Moderator',
    'Course Creator','Batch Evaluator'] AS roster,
   r.roles && ARRAY['Admin','ERP Admin'] AS records,
   r.roles && ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor','Viewer'] AS crm,
   -- A CRM User works only with their own contacts, as in migration 005.
   'CRM User'=ANY(r.roles) AND NOT r.roles && ARRAY['Admin','CRM Admin','CRM Manager','Counsellor'] AS own_only,
   r.roles && ARRAY['Admin','HR Manager','HR User','Leave Approver'] AS hr,
   NOT r.roles <@ ARRAY['Parent','Student','LMS Student','CRM Contractor'] AS staff
  FROM campus.memberships m CROSS JOIN LATERAL (SELECT coalesce(m.profiles,ARRAY[m.access_role]) AS roles) r
  WHERE m.school_id=campus.school_ctx() AND m.user_id=campus.user_ctx() AND m.active
 ), people AS MATERIALIZED (
  -- Two records can turn out to be one person later. The newest photo wins.
  SELECT DISTINCT ON (x.person) x.person,split_part(x.person,':',1) AS kind,
   CASE WHEN x.person NOT LIKE 'login:%' THEN split_part(x.person,':',2)::uuid END AS ref,x.id
  FROM (SELECT campus.photo_person(p.subject) AS person,p.id,p.created FROM campus.photos p
   WHERE p.school_id=campus.school_ctx() AND (only_photo IS NULL OR p.id=only_photo)) x
  ORDER BY x.person,x.created DESC,x.id
 ), pupils AS MATERIALIZED (
  SELECT p.id AS photo,s.id AS student,x.enquiry_id AS lead,s.school_id
  FROM people p JOIN campus.students s ON s.school_id=campus.school_ctx() AND p.kind='student' AND s.id=p.ref
  JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
 ), logins AS MATERIALIZED (
  SELECT m.user_id AS login,coalesce('student:'||g.student_id,'guardian:'||g.guardian_id,'login:'||m.user_id) AS person,
   coalesce(m.profiles,ARRAY[m.access_role]) <@ ARRAY['Parent','Student','LMS Student'] AS family
  FROM campus.memberships m LEFT JOIN campus.portal_logins g ON (g.school_id,g.login)=(m.school_id,m.user_id)
  WHERE m.school_id=campus.school_ctx()
 ), crm AS MATERIALIZED (
  SELECT c.id,c.lead FROM campus.contacts c,me
  WHERE me.crm AND c.school_id=me.school AND (NOT me.own_only OR c.owner=me.login)
 ), shown AS (
  SELECT u.* FROM pupils u,me WHERE me.roster OR me.person='student:'||u.student
   OR u.student IN (SELECT f.student_id FROM campus.family_students() f)
 )
 SELECT 'student:'||student,photo FROM shown
 UNION ALL SELECT 'enrolment:'||a.id,s.photo FROM shown s
  JOIN campus.annual_enrolments a ON (a.school_id,a.student_id)=(s.school_id,s.student)
 UNION ALL SELECT 'lead:'||u.lead,u.photo FROM pupils u JOIN crm c ON c.lead=u.lead
 UNION ALL SELECT p.person,p.id FROM people p JOIN crm c ON p.kind='lead' AND c.lead=p.ref
 UNION ALL SELECT p.person,p.id FROM people p JOIN crm c ON p.kind='contact' AND c.id=p.ref
 UNION ALL SELECT DISTINCT 'contact:'||c.id,p.id FROM people p
  JOIN campus.student_guardians l ON l.school_id=campus.school_ctx() AND l.guardian_id=p.ref
  JOIN campus.students s ON (s.school_id,s.id)=(l.school_id,l.student_id)
  JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
  JOIN crm c ON c.lead=x.enquiry_id
  WHERE p.kind='guardian' AND campus.photo_person('contact:'||c.id)=p.person
 UNION ALL SELECT p.person,p.id FROM people p,me WHERE p.kind='guardian' AND (me.records OR me.person=p.person)
 UNION ALL SELECT 'login:'||l.login,p.id FROM people p JOIN logins l ON l.person=p.person,me
  WHERE l.login=me.login OR (me.staff AND NOT l.family)
 UNION ALL SELECT 'employee:'||e.id,p.id FROM campus.employees e LEFT JOIN logins l ON l.login=e.login
  JOIN people p ON p.person=coalesce(l.person,'employee:'||e.id),me
  WHERE e.school_id=campus.school_ctx() AND (me.hr OR e.login=me.login)
$$;

-- Who a photo would belong to, and whether this member may change it. No row means no such record.
CREATE FUNCTION campus.photo_target(who text) RETURNS TABLE(person text, allowed boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 school text := campus.school_ctx(); me text := campus.user_ctx();
 kind text := split_part(who,':',1); ref text := split_part(who,':',2);
 records boolean := campus.has_role(ARRAY['Admin','ERP Admin']);
BEGIN
 IF NOT EXISTS(SELECT FROM campus.memberships WHERE school_id=school AND user_id=me AND active) THEN RETURN; END IF;
 IF who='me' THEN person := campus.photo_person('login:'||me); allowed := true; RETURN NEXT; RETURN; END IF;
 IF NOT (CASE kind
  WHEN 'student' THEN EXISTS(SELECT FROM campus.students WHERE school_id=school AND id=ref::uuid)
  WHEN 'guardian' THEN EXISTS(SELECT FROM campus.guardians WHERE school_id=school AND id=ref::uuid)
  WHEN 'employee' THEN EXISTS(SELECT FROM campus.employees WHERE school_id=school AND id=ref::uuid)
  WHEN 'lead' THEN EXISTS(SELECT FROM campus.enquiries WHERE school_id=school AND id=ref::uuid)
  WHEN 'contact' THEN EXISTS(SELECT FROM campus.contacts WHERE school_id=school AND id=ref::uuid)
  ELSE false END) THEN RETURN; END IF;
 IF kind IN ('lead','contact') AND campus.has_role(ARRAY['CRM User'])
  AND NOT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','Counsellor'])
  AND NOT EXISTS(SELECT FROM campus.contacts c WHERE c.school_id=school AND c.owner=me
   AND ref::uuid=CASE kind WHEN 'lead' THEN c.lead ELSE c.id END) THEN RETURN; END IF;
 person := campus.photo_person(who);
 allowed := CASE kind
  WHEN 'student' THEN records OR ref::uuid IN (SELECT f.student_id FROM campus.family_students() f)
  WHEN 'guardian' THEN records
  WHEN 'employee' THEN campus.hr_manager()
  -- After admission the photo belongs to the student record, so the school office changes it there.
  ELSE campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor'])
   AND (records OR split_part(person,':',1) IN ('lead','contact')) END;
 RETURN NEXT;
END $$;

CREATE FUNCTION campus.remove_photo(who text) RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target record; n integer;
BEGIN
 SELECT * INTO target FROM campus.photo_target(who);
 IF target.allowed IS NOT TRUE THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(43,hashtext(campus.school_ctx()||target.person));
 DELETE FROM campus.photos p WHERE p.school_id=campus.school_ctx() AND campus.photo_person(p.subject)=target.person;
 GET DIAGNOSTICS n = ROW_COUNT;
 RETURN n;
END $$;
CREATE FUNCTION campus.save_photo(who text, photo uuid, size integer, stored text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE target text; kind text; ref text;
BEGIN
 -- Also checks that this member may change it.
 PERFORM campus.remove_photo(who);
 SELECT person INTO target FROM campus.photo_target(who);
 kind := split_part(target,':',1); ref := split_part(target,':',2);
 INSERT INTO campus.photos(school_id,id,login,student_id,guardian_id,employee_id,lead,contact_id,bytes,object_key,actor)
 VALUES(campus.school_ctx(),photo,CASE kind WHEN 'login' THEN ref END,CASE kind WHEN 'student' THEN ref::uuid END,
  CASE kind WHEN 'guardian' THEN ref::uuid END,CASE kind WHEN 'employee' THEN ref::uuid END,
  CASE kind WHEN 'lead' THEN ref::uuid END,CASE kind WHEN 'contact' THEN ref::uuid END,size,stored,campus.user_ctx());
END $$;
CREATE FUNCTION campus.photo_file(photo uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT p.object_key FROM campus.photos p WHERE p.school_id=campus.school_ctx() AND p.id=$1
  AND EXISTS(SELECT FROM campus.photo_links($1))
$$;
-- A merged lead gives its photos to the lead that is kept, unless that one has its own.
CREATE FUNCTION campus.merge_lead_photos(gone uuid, kept uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE school text := campus.school_ctx(); old_contact uuid; new_contact uuid;
BEGIN
 IF NOT campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor']) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT id INTO old_contact FROM campus.contacts WHERE school_id=school AND lead=gone;
 SELECT id INTO new_contact FROM campus.contacts WHERE school_id=school AND lead=kept;
 UPDATE campus.photos p SET lead=kept WHERE p.school_id=school AND p.lead=gone AND NOT EXISTS(SELECT FROM campus.photos o
  WHERE o.school_id=school AND campus.photo_person(o.subject)=campus.photo_person('lead:'||kept));
 UPDATE campus.photos p SET contact_id=new_contact WHERE p.school_id=school AND p.contact_id=old_contact
  AND NOT EXISTS(SELECT FROM campus.photos o
   WHERE o.school_id=school AND campus.photo_person(o.subject)=campus.photo_person('contact:'||new_contact));
END $$;
REVOKE ALL ON FUNCTION campus.photo_person(text),campus.photo_links(uuid),campus.photo_target(text),
 campus.remove_photo(text),campus.save_photo(text,uuid,integer,text),campus.photo_file(uuid),
 campus.merge_lead_photos(uuid,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.photo_links(uuid),campus.photo_target(text),campus.remove_photo(text),
 campus.save_photo(text,uuid,integer,text),campus.photo_file(uuid),campus.merge_lead_photos(uuid,uuid) TO campus_api;
