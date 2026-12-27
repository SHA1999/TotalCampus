-- The mother's and father's names of each student, as certificates and board forms need them.
-- A guardian record is a person the school contacts. A parent's name is kept even when they are not one.

-- Null means nobody has said yet. An empty name means that the family has none to give.
ALTER TABLE campus.students
 ADD COLUMN mother_name text CHECK(mother_name='' OR length(btrim(mother_name)) BETWEEN 2 AND 80),
 ADD COLUMN father_name text CHECK(father_name='' OR length(btrim(father_name)) BETWEEN 2 AND 80);
GRANT UPDATE(mother_name,father_name) ON campus.students TO campus_api;

-- What the desk or a student list said about the parents before the student exists: {"mother":"Anita Rao","father":""}.
ALTER TABLE campus.enquiries ADD COLUMN parents jsonb CHECK(jsonb_typeof(parents)='object');
GRANT UPDATE(parents) ON campus.enquiries TO campus_api;

-- Which certificates name: both parents, or the one the school chose.
ALTER TABLE campus.school_profiles
 ADD COLUMN certificate_parents text NOT NULL DEFAULT 'Both' CHECK(certificate_parents IN ('Both','Father','Mother'));
GRANT INSERT(certificate_parents),UPDATE(certificate_parents) ON campus.school_profiles TO campus_api;

CREATE FUNCTION campus.parent_side(relationship text) RETURNS text
LANGUAGE sql IMMUTABLE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN r IN ('mother','mom','mum') THEN 'Mother' WHEN r IN ('father','dad') THEN 'Father'
  WHEN r='parent' THEN 'Parent' END FROM lower(btrim(relationship)) r
$$;

-- The names for official papers. A name that was not recorded comes from the one guardian whom the office
-- verified as that parent. The guardian is somebody else whom the office verified.
CREATE FUNCTION campus.student_parents(student uuid)
RETURNS TABLE(mother text, father text, guardian text, relationship text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH known AS (
  SELECT g.id,g.name,g.phone,l.relationship,campus.parent_side(l.relationship) AS side
  FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
  WHERE l.school_id=campus.school_ctx() AND l.student_id=student AND l.status='Verified' AND g.merged_into IS NULL
 )
 SELECT coalesce(s.mother_name,(SELECT min(k.name) FROM known k WHERE k.side='Mother' HAVING count(*)=1)),
  coalesce(s.father_name,(SELECT min(k.name) FROM known k WHERE k.side='Father' HAVING count(*)=1)),
  o.name,o.relationship
 FROM campus.students s LEFT JOIN LATERAL (SELECT k.name,k.relationship FROM known k WHERE k.side IS NULL
  ORDER BY k.phone='',k.name,k.id LIMIT 1) o ON true
 WHERE s.school_id=campus.school_ctx() AND s.id=student AND campus.sees_student(s.id)
  AND (SELECT campus.student_records_manager())
$$;
REVOKE ALL ON FUNCTION campus.parent_side(text),campus.student_parents(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.student_parents(uuid) TO campus_api;

-- A new student takes over what the lead knows about the parents.
DO $$
DECLARE r record; body text;
BEGIN
 SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p
  WHERE p.pronamespace='campus'::regnamespace AND p.proname='initialize_student_records';
 FOR r IN SELECT * FROM (VALUES
  ('e.student,e.guardian,e.phone,','e.student,e.guardian,e.phone,e.parents,'),
  ('(school_id,id,origin_enrolment_id,name,birth_date)','(school_id,id,origin_enrolment_id,name,birth_date,mother_name,father_name)'),
  ('origin_enrolment_id,student,birth_date FROM admissions','origin_enrolment_id,student,birth_date,parents->>''mother'',parents->>''father'' FROM admissions')
 ) x(old,new) LOOP
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN
   RAISE EXCEPTION 'Cannot update initialize_student_records'; END IF;
  body := replace(body,r.old,r.new);
 END LOOP;
 EXECUTE body;
END $$;
