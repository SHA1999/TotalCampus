-- Answering an enquiry in one go: the school's own answers, the fees of a class, and the reply that was
-- sent with its fee quotation. See docs/crm.md.

-- What the school says about a topic. Several rows may share a topic, each for its own classes.
CREATE TABLE campus.enquiry_answers (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  topic text NOT NULL CHECK(length(topic) BETWEEN 2 AND 60),
  -- Words in an email that ask for this topic, besides the ones the system knows.
  words text[] NOT NULL DEFAULT '{}' CHECK(cardinality(words)<=12),
  body text NOT NULL CHECK(length(body) BETWEEN 3 AND 1500),
  -- Empty means every class.
  grades integer[] NOT NULL DEFAULT '{}',
  position integer NOT NULL DEFAULT 1 CHECK(position BETWEEN 1 AND 99),
  version integer NOT NULL DEFAULT 1,
  actor text NOT NULL,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
ALTER TABLE campus.enquiry_answers ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.enquiry_answers FORCE ROW LEVEL SECURITY;
CREATE POLICY answers_read ON campus.enquiry_answers FOR SELECT TO campus_api
 USING(school_id=campus.school_ctx() AND (SELECT campus.onboarding_reader()));
CREATE POLICY answers_write ON campus.enquiry_answers TO campus_api
 USING(school_id=campus.school_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin']))
 WITH CHECK(school_id=campus.school_ctx() AND actor=campus.user_ctx() AND campus.has_role(ARRAY['Admin','CRM Admin']));
GRANT SELECT,DELETE,INSERT(school_id,id,topic,words,body,grades,position,actor),
 UPDATE(topic,words,body,grades,position,version,actor) ON campus.enquiry_answers TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.enquiry_answers
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- A reply that was sent. It carries the id of its message. The amounts are kept as they were quoted,
-- so a later change to a fee plan does not change what the family was told.
CREATE TABLE campus.enquiry_replies (
  school_id text NOT NULL, id uuid NOT NULL,
  lead uuid NOT NULL,
  grade integer NOT NULL, year integer NOT NULL CHECK(year BETWEEN 2000 AND 2100),
  -- What the email and the PDF show.
  content jsonb NOT NULL CHECK(jsonb_typeof(content)='object'),
  -- QT-<year>-<number>. Null when the reply has no quotation.
  number text CHECK(number ~ '^QT-[0-9]{4}-[0-9]{6,}$'),
  -- Paise. The admission fee before the concession, and everything for the first year after it.
  admission bigint CHECK(admission>=0),
  concession bigint NOT NULL DEFAULT 0 CHECK(concession>=0),
  concession_reason text NOT NULL DEFAULT '' CHECK(length(concession_reason)<=120),
  total bigint CHECK(total>=0),
  valid_until date,
  -- Until when the family's personal link opens. Null when the reply has none.
  link_until timestamptz,
  opened timestamptz,
  actor text NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,number),
  FOREIGN KEY(school_id,id) REFERENCES campus.interactions,
  FOREIGN KEY(school_id,lead) REFERENCES campus.enquiries,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships,
  CHECK((number IS NULL)=(total IS NULL) AND (number IS NULL)=(valid_until IS NULL) AND (number IS NULL)=(admission IS NULL)),
  CHECK(concession<=coalesce(admission,0) AND (concession=0 OR concession_reason<>''))
);
CREATE INDEX lead_replies ON campus.enquiry_replies(school_id,lead,created DESC);
ALTER TABLE campus.enquiry_replies ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.enquiry_replies FORCE ROW LEVEL SECURITY;
CREATE POLICY replies_read ON campus.enquiry_replies FOR SELECT TO campus_api
 USING(school_id=campus.school_ctx() AND (SELECT campus.onboarding_reader()));
CREATE POLICY replies_insert ON campus.enquiry_replies FOR INSERT TO campus_api
 WITH CHECK(school_id=campus.school_ctx() AND actor=campus.user_ctx() AND (SELECT campus.onboarding_staff()));
CREATE POLICY replies_update ON campus.enquiry_replies FOR UPDATE TO campus_api
 USING(school_id=campus.school_ctx() AND (SELECT campus.onboarding_staff()))
 WITH CHECK(school_id=campus.school_ctx());
CREATE POLICY assigned_leads ON campus.enquiry_replies AS RESTRICTIVE TO campus_api
 USING(NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.contacts c
  WHERE (c.school_id,c.lead)=(enquiry_replies.school_id,enquiry_replies.lead)));
CREATE POLICY own_branches ON campus.enquiry_replies AS RESTRICTIVE TO campus_api
 USING((SELECT campus.my_branches()) IS NULL OR EXISTS(SELECT FROM campus.enquiries e
  WHERE (e.school_id,e.id)=(enquiry_replies.school_id,enquiry_replies.lead)));
-- What was quoted never changes. A merge moves the reply to the lead that stays.
GRANT SELECT,INSERT(school_id,id,lead,grade,year,content,number,admission,concession,concession_reason,total,
 valid_until,link_until,actor),UPDATE(lead,opened) ON campus.enquiry_replies TO campus_api;

-- Admissions staff quote fees without access to the accounts. Only the names, amounts and due dates of
-- active plans are given. A branch's own plan replaces the plan of the same name for every branch.
CREATE FUNCTION campus.enquiry_fees(for_year integer, for_grade integer, for_branch uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(jsonb_agg(jsonb_build_object('id',p.id,'name',p.name,
   'items',(SELECT jsonb_agg(jsonb_build_object('name',i.name,'amount',i.amount) ORDER BY i.line)
     FROM campus.fee_plan_items i WHERE (i.school_id,i.plan_id)=(p.school_id,p.id)),
   'instalments',(SELECT coalesce(jsonb_agg(jsonb_build_object('label',n.label,'due',n.due,'share',n.share) ORDER BY n.line),'[]')
     FROM campus.fee_instalments n WHERE (n.school_id,n.plan_id)=(p.school_id,p.id)))
   ORDER BY NOT p.name ILIKE '%admission%',lower(p.name)),'[]')
 FROM campus.fee_plans p WHERE campus.onboarding_reader() AND p.school_id=campus.school_ctx() AND p.active
  AND p.year=for_year AND p.grade=for_grade AND (p.branch_id IS NULL OR p.branch_id=for_branch)
  AND NOT (p.branch_id IS NULL AND EXISTS(SELECT FROM campus.fee_plans b WHERE b.school_id=p.school_id AND b.active
   AND b.year=p.year AND b.grade=p.grade AND b.branch_id=for_branch AND lower(b.name)=lower(p.name)))
$$;
-- The classes that have a fee plan for a year.
CREATE FUNCTION campus.priced_grades(for_year integer) RETURNS integer[]
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(array_agg(DISTINCT p.grade),'{}') FROM campus.fee_plans p
  WHERE campus.onboarding_reader() AND p.school_id=campus.school_ctx() AND p.active AND p.year=for_year
$$;
REVOKE ALL ON FUNCTION campus.enquiry_fees(integer,integer,uuid),campus.priced_grades(integer) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.enquiry_fees(integer,integer,uuid),campus.priced_grades(integer) TO campus_api;
