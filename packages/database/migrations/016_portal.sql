-- The portal for parents and students.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.memberships'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%profiles%';
 EXECUTE format('ALTER TABLE campus.memberships DROP CONSTRAINT %I',c);
END $$;
ALTER TABLE campus.memberships ADD CONSTRAINT member_profiles
 CHECK (profiles IS NULL OR (cardinality(profiles) BETWEEN 1 AND 21 AND profiles <@ ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor','ERP Admin','Education User','Accounts Manager','Accounts User','Moderator','Course Creator','Batch Evaluator','LMS Student','HR Manager','HR User','Leave Approver','Employee','Parent','Student']));

-- The earliest tables were readable by every member, because every member was staff.
CREATE FUNCTION campus.family_only() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
   AND user_id=campus.user_ctx() AND profiles <@ ARRAY['Parent','Student'])
$$;
REVOKE ALL ON FUNCTION campus.family_only() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_only() TO campus_api;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['enquiries','courses','enrolments','invoices','receipts','events','activity','lesson_completions',
   'contacts','organisations','deals','tasks','templates','rules','custom_fields','interactions','media','preferences'] LOOP
  EXECUTE format('CREATE POLICY staff_only ON campus.%I AS RESTRICTIVE TO campus_api
    USING (NOT (SELECT campus.family_only())) WITH CHECK (NOT (SELECT campus.family_only()))',t);
 END LOOP;
END $$;
CREATE OR REPLACE FUNCTION campus.directory() RETURNS TABLE (login text, name text, role text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT user_id,display_name,access_role,active FROM campus.memberships
 WHERE school_id=campus.school_ctx() AND EXISTS(
  SELECT FROM campus.memberships WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
   AND NOT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student']
 )
$$;
CREATE OR REPLACE FUNCTION campus.app_directory() RETURNS TABLE(login text, profiles text[], contractor boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id, CASE WHEN a.access_role='Admin' THEN coalesce(m.profiles,ARRAY[m.access_role]) END,
  coalesce('CRM Contractor'=ANY(m.profiles),false)
 FROM campus.memberships m JOIN campus.memberships a ON a.school_id=m.school_id
 WHERE m.school_id=campus.school_ctx() AND a.user_id=campus.user_ctx() AND a.active
 AND NOT coalesce(a.profiles,ARRAY[a.access_role]) <@ ARRAY['Parent','Student']
 AND (a.access_role='Admin' OR m.profiles IS NULL OR m.profiles && ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor'])
$$;

-- Ties a sign-in to one guardian or one student. Nothing is matched by name, phone or email.
CREATE TABLE campus.portal_logins (
  school_id text NOT NULL, login text NOT NULL, guardian_id uuid, student_id uuid,
  actor text NOT NULL, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,login), UNIQUE(school_id,guardian_id), UNIQUE(school_id,student_id),
  FOREIGN KEY(school_id,login) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,guardian_id) REFERENCES campus.guardians,
  FOREIGN KEY(school_id,student_id) REFERENCES campus.students,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK(num_nonnulls(guardian_id,student_id)=1)
);
ALTER TABLE campus.portal_logins ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.portal_logins FORCE ROW LEVEL SECURITY;
CREATE POLICY records_read ON campus.portal_logins FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));
CREATE POLICY records_insert ON campus.portal_logins FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx() AND (SELECT campus.student_records_manager()));
CREATE POLICY records_delete ON campus.portal_logins FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.student_records_manager()));
GRANT SELECT,DELETE,INSERT(school_id,login,guardian_id,student_id,actor) ON campus.portal_logins TO campus_api;

-- Active sign-ins with a family role, for the people who link them.
CREATE FUNCTION campus.portal_candidates() RETURNS TABLE(login text, name text, role text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name,r FROM campus.memberships m CROSS JOIN unnest(ARRAY['Parent','Student']) r
 WHERE m.school_id=campus.school_ctx() AND m.active AND r=ANY(m.profiles) AND (SELECT campus.student_records_manager())
$$;

-- The students this sign-in may see. A guardian's link must be verified, and revoking it works at once.
CREATE FUNCTION campus.family_students() RETURNS TABLE(student_id uuid, relationship text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT l.student_id,l.relationship FROM campus.portal_logins p
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
 JOIN campus.student_guardians l ON (l.school_id,l.guardian_id)=(p.school_id,p.guardian_id)
 WHERE p.school_id=campus.school_ctx() AND p.login=campus.user_ctx() AND m.active AND 'Parent'=ANY(m.profiles)
  AND l.status='Verified'
 UNION ALL
 SELECT p.student_id,NULL FROM campus.portal_logins p
 JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
 WHERE p.school_id=campus.school_ctx() AND p.login=campus.user_ctx() AND m.active AND 'Student'=ANY(m.profiles)
  AND p.student_id IS NOT NULL
$$;
-- The active year, or the latest one for a student who has left.
CREATE FUNCTION campus.family_children() RETURNS TABLE(id uuid, name text, relationship text, "admissionNo" text,
 "enrolmentId" uuid, active boolean, year integer, grade integer, section text, "sectionId" uuid, roll integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id,s.name,f.relationship,'TC-'||lpad(x.admission_no::text,greatest(4,length(x.admission_no::text)),'0'),
  a.id,a.active,a.year,a.grade,c.name,c.id,p.roll
 FROM campus.family_students() f
 JOIN campus.students s ON s.school_id=campus.school_ctx() AND s.id=f.student_id
 JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
 JOIN LATERAL (SELECT * FROM campus.annual_enrolments e WHERE (e.school_id,e.student_id)=(s.school_id,s.id)
  ORDER BY e.active DESC,e.year DESC NULLS LAST,e.created DESC LIMIT 1) a ON true
 LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
 LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id)
$$;
CREATE FUNCTION campus.family_notices() RETURNS TABLE(id uuid, title text, body text, audience text, grade integer,
 starts text, ends text, active boolean, version integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n.id,n.title,n.body,n.audience,n.grade,n.starts::text,n.ends::text,n.active,n.version FROM campus.notices n
 WHERE n.school_id=campus.school_ctx() AND n.active AND n.audience IN ('Everyone','Families')
  AND campus.school_day() BETWEEN n.starts AND coalesce(n.ends,'infinity')
  AND EXISTS(SELECT FROM campus.family_children() c WHERE n.grade IS NULL OR (c.active AND c.grade=n.grade))
 ORDER BY n.starts DESC,n.created DESC,n.id LIMIT 50
$$;

-- Everything the portal shows for one student, or NULL when this sign-in has no link to them.
-- Staff logins, ledger entries and other students' records stay out of it.
CREATE FUNCTION campus.family_record(student uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH child AS MATERIALIZED (
  SELECT c.*,campus.school_ctx() AS school,campus.school_day() AS today FROM campus.family_children() c WHERE c.id=student
 )
 SELECT jsonb_build_object(
  'attendance',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',m.day,'status',m.status) ORDER BY m.day DESC),'[]')
    FROM campus.attendance_marks m WHERE m.school_id=k.school AND m.enrolment_id=k."enrolmentId"),
  'leave',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',l.id,'from',l.from_day,'to',l.to_day,'reason',l.reason,
      'status',l.status,'version',l.version,'mine',l.requested_by=campus.user_ctx()) ORDER BY l.from_day DESC,l.created DESC),'[]')
    FROM campus.student_leave l WHERE l.school_id=k.school AND l.enrolment_id=k."enrolmentId"),
  'holidays',(SELECT coalesce(jsonb_agg(jsonb_build_object('day',h.day,'name',h.name) ORDER BY h.day),'[]')
    FROM (SELECT * FROM campus.holidays WHERE school_id=k.school AND day>=k.today ORDER BY day LIMIT 20) h),
  'days',(SELECT to_jsonb(w.days) FROM campus.school_weeks w WHERE w.school_id=k.school),
  'lessons',(SELECT coalesce(jsonb_agg(jsonb_build_object('weekday',t.weekday,'period',t.period,
      'starts',to_char(p.starts,'HH24:MI'),'ends',to_char(p.ends,'HH24:MI'),'subject',u.name,
      'teacher',m.display_name,'room',r.name) ORDER BY t.weekday,t.period),'[]')
    FROM campus.timetable_lessons t JOIN campus.periods p ON (p.school_id,p.number)=(t.school_id,t.period)
    JOIN campus.subjects u ON (u.school_id,u.id)=(t.school_id,t.subject_id)
    LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(t.school_id,t.teacher)
    LEFT JOIN campus.rooms r ON (r.school_id,r.id)=(t.school_id,t.room_id)
    WHERE k.active AND t.school_id=k.school AND t.section_id=k."sectionId"),
  'papers',(SELECT coalesce(jsonb_agg(jsonb_build_object('exam',e.name,'subject',u.name,'held',p.held,
      'starts',to_char(p.starts,'HH24:MI'),'ends',to_char(p.ends,'HH24:MI'),'maximum',p.maximum) ORDER BY p.held,p.starts),'[]')
    FROM campus.exams e JOIN campus.exam_papers p ON (p.school_id,p.exam_id)=(e.school_id,e.id)
    JOIN campus.subjects u ON (u.school_id,u.id)=(p.school_id,p.subject_id)
    WHERE k.active AND NOT e.published AND e.school_id=k.school AND (e.year,e.grade)=(k.year,k.grade) AND p.held>=k.today),
  'reports',(SELECT coalesce(jsonb_agg(jsonb_build_object('examId',e.id,'exam',e.name,'year',e.year,'grade',e.grade,
      'issue',e.issue,'card',r.card) ORDER BY e.year DESC,e.created DESC),'[]')
    FROM campus.report_cards r JOIN campus.exams e ON (e.school_id,e.id,e.issue)=(r.school_id,r.exam_id,r.issue)
    JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(r.school_id,r.enrolment_id)
    WHERE r.school_id=k.school AND a.student_id=k.id AND e.published),
  'bills',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.bill_id,'label',b.label,'issued',b.issued,'due',b.due,
      'amount',b.amount,'paid',b.paid,'conceded',b.conceded,'outstanding',b.outstanding,
      'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount) ORDER BY i.line)
        FROM campus.fee_bill_items i WHERE (i.school_id,i.bill_id)=(b.school_id,b.bill_id)),
      'payments',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',y.kind,'method',y.method,'reference',y.reference,
          'posted',y.posted,'amount',y.amount) ORDER BY y.posted,y.id),'[]')
        FROM campus.fee_payments y WHERE (y.school_id,y.bill_id)=(b.school_id,b.bill_id) AND y.reversal_entry IS NULL)
      ) ORDER BY b.due DESC,b.bill_id),'[]')
    FROM campus.fee_balances b WHERE b.school_id=k.school AND b.student_id=k.id AND NOT b.cancelled),
  'services',(SELECT coalesce(jsonb_agg(jsonb_build_object('kind',g.kind,'name',g.name,'place',g.place,'contact',g.contact,
      'phone',g.phone,'starts',v.starts,'stop',(SELECT s FROM jsonb_array_elements(g.stops) s WHERE s->>'name'=v.stop LIMIT 1))
      ORDER BY g.kind DESC),'[]')
    FROM campus.service_members v JOIN campus.service_groups g ON (g.school_id,g.id)=(v.school_id,v.group_id)
    WHERE v.school_id=k.school AND v.student_id=k.id AND v.ends IS NULL)
 ) FROM child k
$$;

-- A parent asks for leave for a placed student in the current year. Staff decide, as before.
CREATE FUNCTION campus.family_leave(enrolment uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.family_children() c WHERE c."enrolmentId"=enrolment AND c.active
  AND c."sectionId" IS NOT NULL AND c.relationship IS NOT NULL)
$$;
CREATE POLICY family_request ON campus.student_leave FOR INSERT TO campus_api WITH CHECK (
 school_id=campus.school_ctx() AND requested_by=campus.user_ctx() AND campus.family_leave(enrolment_id));
CREATE FUNCTION campus.cancel_family_leave(leave uuid, seen integer) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.student_leave SET status='Cancelled',decided_by=campus.user_ctx(),version=version+1
 WHERE school_id=campus.school_ctx() AND id=leave AND version=seen AND status='Pending'
  AND requested_by=campus.user_ctx() AND campus.family_leave(enrolment_id);
 RETURN FOUND;
END $$;
REVOKE ALL ON FUNCTION campus.portal_candidates(),campus.family_students(),campus.family_children(),campus.family_notices(),
 campus.family_record(uuid),campus.family_leave(uuid),campus.cancel_family_leave(uuid,integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.portal_candidates(),campus.family_children(),campus.family_notices(),
 campus.family_record(uuid),campus.family_leave(uuid),campus.cancel_family_leave(uuid,integer) TO campus_api;
