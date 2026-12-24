-- A school can run several branches, such as two campuses in one city. Everything stays inside one school.
-- Every school starts with one branch, and a school with one branch never has to choose it.
CREATE TABLE campus.branches (
  school_id text NOT NULL REFERENCES campus.schools,
  id uuid NOT NULL DEFAULT gen_random_uuid(),
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 40 AND name=btrim(name)),
  address text NOT NULL DEFAULT '' CHECK(length(address)<=200),
  phone text NOT NULL DEFAULT '' CHECK(length(phone)<=40),
  -- The branch that records belong to when nobody chose one.
  main boolean NOT NULL DEFAULT false,
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  CHECK(active OR NOT main)
);
CREATE UNIQUE INDEX branch_name ON campus.branches(school_id,lower(name));
CREATE UNIQUE INDEX main_branch ON campus.branches(school_id) WHERE main;
ALTER TABLE campus.branches ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.branches FORCE ROW LEVEL SECURITY;
CREATE POLICY branch_read ON campus.branches FOR SELECT TO campus_api USING (school_id=campus.school_ctx());
CREATE POLICY branch_insert ON campus.branches FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND NOT main AND (SELECT campus.has_role(ARRAY['Admin'])));
CREATE POLICY branch_update ON campus.branches FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])));
GRANT SELECT,INSERT(school_id,id,name,address,phone),UPDATE(name,address,phone,active,version)
 ON campus.branches TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.branches
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

INSERT INTO campus.branches(school_id,name,main) SELECT id,'Main branch',true FROM campus.schools;
CREATE FUNCTION campus.create_main_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.branches(school_id,name,main) VALUES(NEW.id,'Main branch',true);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.create_main_branch() FROM PUBLIC;
CREATE TRIGGER create_main_branch AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.create_main_branch();

-- The school's only open branch, or nothing when there is a choice to make.
CREATE FUNCTION campus.only_branch(target text) RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT min(id::text)::uuid FROM campus.branches WHERE school_id=target AND active HAVING count(*)=1
$$;
REVOKE ALL ON FUNCTION campus.only_branch(text) FROM PUBLIC;

-- A section belongs to one branch for good, like its class and year. Two branches can each have a 5 A.
ALTER TABLE campus.sections ADD COLUMN branch_id uuid;
UPDATE campus.sections s SET branch_id=b.id FROM campus.branches b WHERE b.school_id=s.school_id AND b.main;
ALTER TABLE campus.sections ALTER COLUMN branch_id SET NOT NULL,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches,
 DROP CONSTRAINT sections_school_id_year_grade_name_key,
 ADD UNIQUE(school_id,branch_id,year,grade,name);
-- Every school-year reader looks sections up by year and class.
CREATE INDEX section_class ON campus.sections(school_id,year,grade);
CREATE FUNCTION campus.section_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 NEW.branch_id := coalesce(NEW.branch_id,(SELECT id FROM campus.branches WHERE school_id=NEW.school_id AND main));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.section_branch() FROM PUBLIC;
CREATE TRIGGER section_branch BEFORE INSERT ON campus.sections
 FOR EACH ROW EXECUTE FUNCTION campus.section_branch();

-- What people call a section. The branch is named only when the school has more than one.
CREATE FUNCTION campus.section_label(name text, branch uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT name||coalesce((SELECT ', '||b.name FROM campus.branches b
  WHERE b.school_id=campus.school_ctx() AND b.id=branch
   AND EXISTS(SELECT FROM campus.branches o WHERE o.school_id=b.school_id AND o.id<>b.id)),'')
$$;
REVOKE ALL ON FUNCTION campus.section_label(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.section_label(text,uuid) TO campus_api;

-- The branch a family asks for. Empty means that nobody has chosen yet, which only happens with several branches.
ALTER TABLE campus.enquiries ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
ALTER TABLE campus.applications ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
-- Filling in the branch is not a change to the lead, so nothing else reacts to it.
ALTER TABLE campus.enquiries DISABLE TRIGGER USER;
ALTER TABLE campus.applications DISABLE TRIGGER USER;
UPDATE campus.enquiries e SET branch_id=b.id FROM campus.branches b WHERE b.school_id=e.school_id AND b.main;
UPDATE campus.applications a SET branch_id=b.id FROM campus.branches b WHERE b.school_id=a.school_id AND b.main;
ALTER TABLE campus.enquiries ENABLE TRIGGER USER;
ALTER TABLE campus.applications ENABLE TRIGGER USER;
CREATE INDEX lead_branch ON campus.enquiries(school_id,branch_id,updated DESC);
CREATE FUNCTION campus.family_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 -- An online application makes its lead under the same id.
 IF NEW.branch_id IS NULL AND TG_TABLE_NAME='enquiries' THEN
  SELECT a.branch_id INTO NEW.branch_id FROM campus.applications a WHERE (a.school_id,a.id)=(NEW.school_id,NEW.id);
 END IF;
 NEW.branch_id := coalesce(NEW.branch_id,campus.only_branch(NEW.school_id));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.family_branch() FROM PUBLIC;
CREATE TRIGGER family_branch BEFORE INSERT ON campus.enquiries
 FOR EACH ROW EXECUTE FUNCTION campus.family_branch();
CREATE TRIGGER family_branch BEFORE INSERT ON campus.applications
 FOR EACH ROW EXECUTE FUNCTION campus.family_branch();
GRANT UPDATE(branch_id) ON campus.enquiries TO campus_api;
GRANT SELECT(branch_id) ON campus.applications TO campus_api;

-- The branch a student studies at, year by year.
ALTER TABLE campus.annual_enrolments ADD COLUMN branch_id uuid;
ALTER TABLE campus.annual_enrolments DISABLE TRIGGER USER;
UPDATE campus.annual_enrolments a SET branch_id=b.id FROM campus.branches b WHERE b.school_id=a.school_id AND b.main;
ALTER TABLE campus.annual_enrolments ENABLE TRIGGER USER;
ALTER TABLE campus.annual_enrolments ALTER COLUMN branch_id SET NOT NULL,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
CREATE INDEX branch_students ON campus.annual_enrolments(school_id,branch_id) WHERE active;
CREATE FUNCTION campus.enrolment_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 NEW.branch_id := coalesce(NEW.branch_id,
  (SELECT p.branch_id FROM campus.annual_enrolments p WHERE (p.school_id,p.id)=(NEW.school_id,NEW.previous_id)),
  (SELECT e.branch_id FROM campus.students s JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
    JOIN campus.enquiries e ON (e.school_id,e.id)=(x.school_id,x.enquiry_id)
    WHERE (s.school_id,s.id)=(NEW.school_id,NEW.student_id)),
  (SELECT id FROM campus.branches WHERE school_id=NEW.school_id AND main));
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.enrolment_branch() FROM PUBLIC;
CREATE TRIGGER enrolment_branch BEFORE INSERT ON campus.annual_enrolments
 FOR EACH ROW EXECUTE FUNCTION campus.enrolment_branch();
-- A student is always at the branch of their section, however they were placed.
CREATE FUNCTION campus.placement_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.annual_enrolments a SET branch_id=s.branch_id FROM campus.sections s
  WHERE (s.school_id,s.id)=(NEW.school_id,NEW.section_id)
   AND (a.school_id,a.id)=(NEW.school_id,NEW.enrolment_id) AND a.branch_id<>s.branch_id;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.placement_branch() FROM PUBLIC;
CREATE TRIGGER placement_branch AFTER INSERT OR UPDATE OF section_id ON campus.placements
 FOR EACH ROW EXECUTE FUNCTION campus.placement_branch();

-- Open branches for the public admission and enquiry forms, where nobody has signed in.
CREATE FUNCTION campus.public_branches(target text) RETURNS TABLE(id uuid, name text, address text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT b.id,b.name,b.address FROM campus.branches b WHERE b.school_id=target AND b.active ORDER BY NOT b.main,lower(b.name)
$$;
REVOKE ALL ON FUNCTION campus.public_branches(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.public_branches(text) TO campus_api;
-- As before, with the branch the family chose. The API checks that it is an open branch of the school.
CREATE OR REPLACE FUNCTION campus.submit_application(target text,app uuid,data jsonb,code text)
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
   email,address,previous_school,previous_admission,documents,note,fee_status,code_hash,branch_id)
 VALUES(target,app,n,s.year,data->>'student',(data->>'birthDate')::date,(data->>'grade')::int,data->>'guardian',
   data->>'relationship',data->>'phone',data->>'email',data->>'address',data->>'previousSchool',
   data->>'previousAdmission',data->'documents',data->>'note',
   CASE WHEN s.fee>0 THEN 'Due' ELSE 'Not required' END,code,(data->>'branch')::uuid);
 INSERT INTO campus.application_events(school_id,application_id,action) VALUES(target,app,'Application submitted');
 RETURN QUERY SELECT n,s.year,s.fee;
END $$;
CREATE OR REPLACE FUNCTION campus.capture_lead(target text, lead_id uuid, data jsonb, via text, key text)
RETURNS TABLE(id uuid, created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s campus.crm_settings; found_id uuid; who text; label text; named boolean;
 -- Ads and callers often leave out the child, and the lead is then named after the parent.
 unnamed constant text := '^(child of |name not given)';
BEGIN
 SELECT * INTO s FROM campus.crm_settings WHERE school_id=target;
 IF via='Form' THEN
  IF NOT coalesce(s.capture_open,false) OR NOT ((data->>'grade')::int = ANY(s.capture_grades)) THEN
   RAISE EXCEPTION 'Enquiries are closed for this class' USING ERRCODE='P0001';
  END IF;
 ELSIF via='Webhook' THEN
  IF s.capture_key IS NULL OR key IS NULL OR s.capture_key<>encode(sha256(convert_to(key,'UTF8')),'hex') THEN
   RAISE EXCEPTION 'Invalid key' USING ERRCODE='42501';
  END IF;
 ELSIF via='Hook' THEN
  IF campus.school_ctx() IS DISTINCT FROM target OR campus.user_ctx() IS DISTINCT FROM 'staff-'||target THEN
   RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
  END IF;
 ELSE
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF campus.school_ctx() IS NOT NULL AND campus.school_ctx()<>target THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(26,hashtext(target));
 named := data->>'student' !~* unnamed;
 SELECT e.id,c.owner INTO found_id,who FROM campus.enquiries e
  JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
  WHERE e.school_id=target AND e.stage NOT IN ('Admitted','Lost')
   AND ((data->>'phone'<>'' AND e.phone=data->>'phone') OR (data->>'email'<>'' AND lower(c.email)=lower(data->>'email')))
   AND (NOT named OR e.student ~* unnamed OR lower(btrim(e.student))=lower(btrim(data->>'student')))
  ORDER BY named AND lower(btrim(e.student))=lower(btrim(data->>'student')) DESC,e.created LIMIT 1;
 IF found_id IS NOT NULL THEN
  UPDATE campus.enquiries e SET branch_id=(data->>'branch')::uuid
   WHERE e.school_id=target AND e.id=found_id AND e.branch_id IS NULL AND data->>'branch' IS NOT NULL;
  label := data->>'source'||CASE WHEN data->>'campaign'<>'' THEN ' · '||(data->>'campaign') ELSE '' END
   ||CASE WHEN data->>'note'<>'' THEN ' · “'||left(regexp_replace(data->>'note','\s+',' ','g'),120)||'”' ELSE '' END;
  INSERT INTO campus.events(school_id,enquiry_id,actor,action)
   VALUES(target,found_id,'staff-'||target,left('Enquired again · '||label,200));
  PERFORM campus.alert_staff(target,who,'Repeat',found_id,
   'Enquired again ('||label||'): '||campus.lead_label(target,found_id));
  RETURN QUERY SELECT found_id,false;
  RETURN;
 END IF;
 INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,note,stage,profile,utm_source,utm_medium,branch_id)
 VALUES(target,lead_id,data->>'student',data->>'guardian',data->>'phone',(data->>'grade')::int,data->>'source',
  data->>'note','New',
  jsonb_build_object('birthDate','','previousSchool','','academicYear','','relationship','','alternatePhone','',
   'city','','address','','temperature','Unrated','campaign',left(data->>'campaign',120),'interests',''),
  left(data->>'utmSource',100),left(data->>'utmMedium',100),(data->>'branch')::uuid);
 IF data->>'email'<>'' THEN
  UPDATE campus.contacts SET email=left(data->>'email',200) WHERE school_id=target AND lead=lead_id;
 END IF;
 INSERT INTO campus.events(school_id,enquiry_id,actor,action)
  VALUES(target,lead_id,'staff-'||target,left('Lead captured · '||(data->>'source'),200));
 RETURN QUERY SELECT lead_id,true;
END $$;
-- Each branch has its own waiting list.
CREATE OR REPLACE FUNCTION campus.application_status(target text,ref_year integer,ref_number integer,code text)
RETURNS TABLE(id uuid, student text, grade integer, status text, fee_status text, fee integer,
  slot_kind text, slot_starts timestamptz, slot_place text, offer_expires date, waitlist integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.id,a.student,a.grade,a.status,a.fee_status,coalesce(s.fee,0),t.kind,t.starts,t.place,a.offer_expires,
   CASE WHEN a.status='Waitlisted' THEN (SELECT count(*)::int FROM campus.applications w
     WHERE w.school_id=a.school_id AND w.year=a.year AND w.grade=a.grade AND w.status='Waitlisted'
       AND w.branch_id IS NOT DISTINCT FROM a.branch_id
       AND (w.created,w.id)<=(a.created,a.id)) END
 FROM campus.applications a
 LEFT JOIN campus.admission_settings s ON s.school_id=a.school_id
 LEFT JOIN campus.admission_slots t ON (t.school_id,t.id)=(a.school_id,a.slot_id)
 WHERE a.school_id=target AND a.year=ref_year AND a.number=ref_number AND a.code_hash=code
$$;
