-- Printed sign-in slips, for families the school does not reach by email. The office prints them for a
-- section at a time. A password is made when its slip is printed and is not kept. See docs/family-sign-in.md.

-- When a slip was printed. The details came from a slip when this equals `used`; a link opened later moves `used` on.
ALTER TABLE campus.account_activations ADD COLUMN printed timestamptz;

-- Students, each with their verified guardians, and what became of each sign-in. Without a login there is
-- none yet. `family` is false for staff who are also parents and for a sign-in that is off.
CREATE FUNCTION campus.slip_people(pupils uuid[]) RETURNS TABLE(student_id uuid, guardian_id uuid, name text,
 login text, family boolean, phone text, email text, opened timestamptz, printed timestamptz, signed_in boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH mine AS (
  SELECT s.school_id,s.id,s.name FROM campus.students s
  WHERE s.school_id=campus.school_ctx() AND s.id=ANY($1) AND (SELECT campus.student_records_manager())
   AND ((SELECT campus.my_branches()) IS NULL OR campus.sees_student(s.id))
 ), people AS (
  SELECT m.school_id,m.id AS student_id,NULL::uuid AS guardian_id,m.name,p.login,'' AS phone,'' AS email
  FROM mine m LEFT JOIN campus.portal_logins p ON (p.school_id,p.student_id)=(m.school_id,m.id)
  UNION ALL
  SELECT m.school_id,m.id,g.id,g.name,p.login,g.phone,coalesce(g.email,'') FROM mine m
  JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(m.school_id,m.id) AND l.status='Verified'
  JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id) AND g.merged_into IS NULL
  LEFT JOIN campus.portal_logins p ON (p.school_id,p.guardian_id)=(g.school_id,g.id)
 )
 SELECT x.student_id,x.guardian_id,x.name,x.login,x.login IS NULL OR (u.active AND campus.is_family(u.profiles)),
  x.phone,x.email,a.used,CASE WHEN a.printed=a.used THEN a.printed END,
  EXISTS(SELECT FROM campus.sessions s WHERE (s.school_id,s.login)=(x.school_id,x.login))
 FROM people x
 LEFT JOIN campus.memberships u ON (u.school_id,u.user_id)=(x.school_id,x.login)
 LEFT JOIN campus.account_activations a ON (a.school_id,a.login)=(x.school_id,x.login)
$$;

-- When the details of a sign-in went on a slip, unless new ones took their place.
CREATE FUNCTION campus.slip_printed(target text) RETURNS timestamptz
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.printed FROM campus.account_activations a WHERE a.school_id=campus.school_ctx() AND a.login=$1
  AND a.printed=a.used AND (SELECT campus.student_records_manager() OR campus.onboarding_staff())
$$;

-- A sign-in for a student who has none, such as one who came from a file. It is named after the Student ID,
-- which the student gets now if there is none. Nobody can use it until it has a password.
CREATE FUNCTION campus.start_student_sign_in(pupil uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s campus.students; pre text; digits integer; joined integer; n bigint; made text;
BEGIN
 IF NOT campus.student_records_manager() OR NOT (campus.my_branches() IS NULL OR campus.sees_student(pupil)) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 SELECT * INTO s FROM campus.students x WHERE x.school_id=campus.school_ctx() AND x.id=pupil FOR UPDATE;
 IF NOT FOUND THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 SELECT p.login INTO made FROM campus.portal_logins p WHERE (p.school_id,p.student_id)=(s.school_id,s.id);
 IF FOUND THEN RETURN made; END IF;
 IF s.student_number IS NULL THEN
  SELECT o.id_prefix,o.id_digits INTO pre,digits FROM campus.onboarding_settings o WHERE o.school_id=s.school_id;
  -- The academic year the student joined in. It starts in April.
  SELECT extract(year FROM x.enrolled-interval '3 months')::integer INTO joined FROM campus.enrolments x
   WHERE (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id);
  pre:=coalesce(pre,'SCH');
  INSERT INTO campus.student_id_counters AS c(school_id,prefix,year,last) VALUES(s.school_id,pre,joined,1)
   ON CONFLICT(school_id,prefix,year) DO UPDATE SET last=c.last+1 RETURNING last INTO n;
  s.student_number:=pre||'-'||joined||'-'||lpad(n::text,greatest(coalesce(digits,6),length(n::text)),'0');
  UPDATE campus.students x SET student_number=s.student_number,version=version+1 WHERE (x.school_id,x.id)=(s.school_id,s.id);
 END IF;
 made:=lower(s.student_number);
 INSERT INTO campus.memberships(school_id,user_id,display_name,access_role,profiles,active)
  VALUES(s.school_id,made,left(s.name,100),'Viewer',ARRAY['Student'],true) ON CONFLICT DO NOTHING;
 -- Someone else has this name.
 IF NOT FOUND THEN RETURN NULL; END IF;
 INSERT INTO campus.portal_logins(school_id,login,student_id,actor) VALUES(s.school_id,made,s.id,campus.user_ctx());
 RETURN made;
END $$;

-- Notes that the details of a family sign-in go on a slip. An open link to them stops working.
CREATE FUNCTION campus.print_sign_in(target text, hashed text, issued timestamptz) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.student_records_manager() THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 IF NOT campus.issue_sign_in(target,hashed,issued,false) THEN RETURN false; END IF;
 UPDATE campus.account_activations a SET used=now(),printed=now() WHERE a.school_id=campus.school_ctx() AND a.login=target;
 PERFORM campus.audit_event('Account','Sign-in slip printed',target,'{}'::jsonb);
 RETURN true;
END $$;

REVOKE ALL ON FUNCTION campus.slip_people(uuid[]),campus.slip_printed(text),campus.start_student_sign_in(uuid),
 campus.print_sign_in(text,text,timestamptz) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.slip_people(uuid[]),campus.slip_printed(text),campus.start_student_sign_in(uuid),
 campus.print_sign_in(text,text,timestamptz) TO campus_api;
