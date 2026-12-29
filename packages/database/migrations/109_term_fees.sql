-- Fees in terms for one student or a whole class, reminders sent by hand, and bills and receipts as files.

-- A bill that is one of the terms a student pays in names the bills of the plan it stands for, in lower case.
-- '*' stands for all of them. The class is then billed without charging this student again.
ALTER TABLE campus.fee_bills ADD COLUMN term_of text[] CHECK(cardinality(term_of) BETWEEN 1 AND 50);
GRANT INSERT(term_of) ON campus.fee_bills TO campus_api;

-- Asks the families of these bills to pay: one alert for each student, whatever the number of bills,
-- and at most one a day. `reached` counts the guardians that the school's alerts can reach.
CREATE FUNCTION campus.remind_fees(bills uuid[]) RETURNS TABLE(student uuid, sent boolean, reached integer)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx(); today date := campus.school_day();
BEGIN
 IF NOT campus.finance_writer() THEN RAISE EXCEPTION 'Not allowed' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 WITH ways AS MATERIALIZED (
  SELECT array_agg(s.channel) AS list FROM campus.notification_settings() s WHERE s.event='Fee due' AND s.enabled
 ), owed AS MATERIALIZED (
  SELECT b.student_id AS pupil,min(b.due) AS due,sum(b.outstanding)::bigint AS amount,
   CASE WHEN count(*)>3 THEN count(*)||' bills'
    ELSE regexp_replace(string_agg(b.label,', ' ORDER BY b.due,b.label),', ([^,]*)$',' and \1') END AS label
  FROM campus.fee_balances b WHERE b.school_id=here AND b.bill_id=ANY(bills) AND NOT b.cancelled AND b.outstanding>0
   AND campus.sees_student(b.student_id)
  GROUP BY b.student_id
 ), reach AS MATERIALIZED (
  SELECT o.pupil,(SELECT count(*)::int FROM campus.student_guardians l
    JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
    LEFT JOIN LATERAL (SELECT p.login FROM campus.portal_logins p
      JOIN campus.memberships m ON (m.school_id,m.user_id)=(p.school_id,p.login)
      WHERE p.school_id=here AND p.guardian_id=g.id AND m.active AND 'Parent'=ANY(m.profiles) LIMIT 1) p ON true
    WHERE l.school_id=here AND l.student_id=o.pupil AND l.status='Verified' AND EXISTS(
     SELECT FROM ways w,unnest(w.list) c WHERE CASE c WHEN 'In-app' THEN p.login IS NOT NULL WHEN 'Email' THEN g.email<>''
       WHEN 'Phone' THEN EXISTS(SELECT FROM campus.phones h WHERE (h.school_id,h.login)=(here,p.login))
       ELSE g.phone<>'' END
      AND NOT EXISTS(SELECT FROM campus.notification_optouts x
       WHERE (x.school_id,x.guardian_id,x.event,x.channel)=(here,g.id,'Fee due',c)))) AS guardians
  FROM owed o
 ), added AS (
  INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
  SELECT here,'Fee due','by hand:'||o.pupil||':'||today,o.pupil,
   jsonb_build_object('student',s.name,'bill',o.label,'amount',campus.rupees(o.amount),'due',campus.pretty_day(o.due)),today
  FROM owed o JOIN reach r ON r.pupil=o.pupil JOIN campus.students s ON (s.school_id,s.id)=(here,o.pupil)
  WHERE r.guardians>0
  ON CONFLICT DO NOTHING RETURNING student_id
 )
 SELECT r.pupil,EXISTS(SELECT FROM added a WHERE a.student_id=r.pupil),r.guardians FROM reach r;
END $$;

-- The last day each student's family was reminded of a fee, by hand or by the automatic alert.
CREATE FUNCTION campus.fee_reminders(pupils uuid[]) RETURNS TABLE(student uuid, last date)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT e.student_id,max(e.due) FROM campus.notification_events e
 WHERE e.school_id=campus.school_ctx() AND e.event='Fee due' AND e.student_id=ANY(pupils) AND e.recipients>0
  AND (SELECT campus.finance_reader()) AND campus.sees_student(e.student_id)
 GROUP BY e.student_id
$$;
CREATE INDEX fee_reminder_days ON campus.notification_events(school_id,student_id,due) WHERE event='Fee due';

-- Whether this sign-in may have the bills of a student: the accounts office, and the family.
CREATE FUNCTION campus.may_read_bills(pupil uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT (campus.finance_reader() AND campus.sees_student(pupil))
  OR EXISTS(SELECT FROM campus.family_students() f WHERE f.student_id=pupil)
$$;

-- What a bill or a receipt says, for the file that staff and families download.
CREATE FUNCTION campus.fee_paper(kind text, paper uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE here text := campus.school_ctx(); answer jsonb; one campus.fee_payments; whole campus.fee_receipts;
BEGIN
 IF kind='bill' THEN
  SELECT jsonb_build_object('voucher',e.voucher,'student',s.name,
    'admissionNo',campus.admission_label(x.admission_no,s.own_admission_no),'grade',a.grade,'year',a.year,
    'label',b.label,'issued',b.issued,'due',b.due,'amount',b.amount,'paid',b.paid,'conceded',b.conceded,
    'outstanding',b.outstanding,
    'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount,'gst',i.gst,'tax',i.tax) ORDER BY i.line)
     FROM campus.fee_bill_items i WHERE (i.school_id,i.bill_id)=(here,b.bill_id))) INTO answer
  FROM campus.fee_balances b
  JOIN campus.journal_entries e ON (e.school_id,e.id)=(here,b.entry_id)
  JOIN campus.students s ON (s.school_id,s.id)=(here,b.student_id)
  JOIN campus.enrolments x ON (x.school_id,x.id)=(here,s.origin_enrolment_id)
  JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(here,b.enrolment_id)
  WHERE b.school_id=here AND b.bill_id=paper AND NOT b.cancelled AND campus.may_read_bills(b.student_id);
  RETURN answer;
 END IF;
 SELECT * INTO one FROM campus.fee_payments y WHERE y.school_id=here AND y.id=paper AND y.kind='Payment'
  AND y.reversal_entry IS NULL;
 -- The bill that was asked for decides who may have the receipt. Other bills on the same receipt show
 -- only to those who may read them.
 IF NOT FOUND OR NOT campus.may_read_bills((SELECT b.student_id FROM campus.fee_bills b
   WHERE (b.school_id,b.id)=(here,one.bill_id))) THEN RETURN NULL; END IF;
 -- An admission fee is received before its bill exists, so the receipt has an entry and a day of its own.
 SELECT * INTO whole FROM campus.fee_receipts r WHERE (r.school_id,r.id)=(here,one.receipt_id);
 SELECT jsonb_build_object('voucher',(SELECT e.voucher FROM campus.journal_entries e
    WHERE (e.school_id,e.id)=(here,coalesce(whole.entry_id,one.entry_id))),
   'posted',coalesce(whole.posted,one.posted),'method',one.method,'reference',one.reference,'amount',sum(y.amount),
   'bills',jsonb_agg(jsonb_build_object('student',s.name,'admissionNo',campus.admission_label(x.admission_no,s.own_admission_no),
     'grade',a.grade,'label',b.label,'voucher',e.voucher,'amount',y.amount,'balance',b.outstanding,
     'tax',(SELECT coalesce(sum(i.tax),0) FROM campus.fee_bill_items i WHERE (i.school_id,i.bill_id)=(here,b.bill_id)))
    ORDER BY s.name,b.due,b.label)) INTO answer
 FROM campus.fee_payments y
 JOIN campus.fee_balances b ON (b.school_id,b.bill_id)=(here,y.bill_id)
 JOIN campus.journal_entries e ON (e.school_id,e.id)=(here,b.entry_id)
 JOIN campus.students s ON (s.school_id,s.id)=(here,b.student_id)
 JOIN campus.enrolments x ON (x.school_id,x.id)=(here,s.origin_enrolment_id)
 JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(here,b.enrolment_id)
 WHERE y.school_id=here AND campus.may_read_bills(b.student_id)
  AND y.reversal_entry IS NULL AND (y.id=one.id OR y.receipt_id=one.receipt_id);
 RETURN answer;
END $$;

REVOKE ALL ON FUNCTION campus.remind_fees(uuid[]),campus.fee_reminders(uuid[]),campus.may_read_bills(uuid),
 campus.fee_paper(text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.remind_fees(uuid[]),campus.fee_reminders(uuid[]),campus.fee_paper(text,uuid) TO campus_api;

-- As before, with the number of the bill and the ID of each payment, so its receipt can be opened.
CREATE OR REPLACE FUNCTION campus.family_bills(student uuid) RETURNS jsonb
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_variable
DECLARE here text := campus.school_ctx();
BEGIN
 IF NOT EXISTS(SELECT FROM campus.family_students() f WHERE f.student_id=student) THEN RETURN NULL; END IF;
 RETURN (SELECT coalesce(jsonb_agg(jsonb_build_object('id',b.bill_id,'label',b.label,'issued',b.issued,'due',b.due,
      'amount',b.amount,'paid',b.paid,'conceded',b.conceded,'outstanding',b.outstanding,
      'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount) ORDER BY i.line)
        FROM campus.fee_bill_items i WHERE (i.school_id,i.bill_id)=(b.school_id,b.bill_id)),
      'payments',(SELECT coalesce(jsonb_agg(jsonb_build_object('id',y.id,'kind',y.kind,'method',y.method,'reference',y.reference,
          'posted',y.posted,'amount',y.amount) ORDER BY y.posted,y.id),'[]')
        FROM campus.fee_payments y WHERE (y.school_id,y.bill_id)=(b.school_id,b.bill_id) AND y.reversal_entry IS NULL)
      ) ORDER BY b.due DESC,b.bill_id),'[]')
    FROM campus.fee_balances b WHERE b.school_id=here AND b.student_id=student AND NOT b.cancelled);
END $$;

-- Three equal terms are exact thirds, so 45,000 is billed as 15,000 three times and not as 33.34% and twice 33.33%.
-- Plans made before keep the shares that some of their bills may already have.
ALTER TABLE campus.fee_plans ADD COLUMN even_terms boolean NOT NULL DEFAULT false;
GRANT INSERT(even_terms) ON campus.fee_plans TO campus_api;
-- As before, with the exact shares of equal terms.
CREATE OR REPLACE FUNCTION campus.enquiry_fees(for_year integer, for_grade integer, for_branch uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,
   'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount) ORDER BY i.line)
     FROM campus.fee_plan_items i WHERE (i.school_id,i.plan_id)=(p.school_id,p.id)),
   'instalments',(SELECT coalesce(jsonb_agg(jsonb_build_object('label',n.label,'due',n.due,'share',CASE WHEN p.even_terms THEN 1 ELSE n.share END) ORDER BY n.line),'[]')
     FROM campus.fee_instalments n WHERE (n.school_id,n.plan_id)=(p.school_id,p.id)))
   ORDER BY NOT p.name ILIKE '%admission%',lower(p.name)),'[]')
 FROM campus.fee_plans p WHERE campus.onboarding_reader() AND p.school_id=campus.school_ctx() AND p.active
  AND p.year=for_year AND p.grade=for_grade AND (p.branch_id IS NULL OR p.branch_id=for_branch)
  AND NOT (p.branch_id IS NULL AND EXISTS(SELECT FROM campus.fee_plans b WHERE b.school_id=p.school_id AND b.active
   AND b.year=p.year AND b.grade=p.grade AND b.branch_id=for_branch AND lower(b.name)=lower(p.name)))
$$;
