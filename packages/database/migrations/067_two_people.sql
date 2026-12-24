-- Two people working on one lead, and a second child from the same family.

-- A task and an organisation count their changes, so a save made from an older copy is refused.
ALTER TABLE campus.tasks ADD COLUMN revision integer NOT NULL DEFAULT 1;
ALTER TABLE campus.organisations ADD COLUMN revision integer NOT NULL DEFAULT 1;
CREATE FUNCTION campus.next_revision() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 NEW.revision := OLD.revision+1;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.next_revision() FROM PUBLIC;
CREATE TRIGGER next_revision BEFORE UPDATE ON campus.tasks
 FOR EACH ROW EXECUTE FUNCTION campus.next_revision();
CREATE TRIGGER next_revision BEFORE UPDATE ON campus.organisations
 FOR EACH ROW EXECUTE FUNCTION campus.next_revision();

-- Merging two leads keeps the visits of both.
GRANT UPDATE(lead) ON campus.visits TO campus_api;

-- Corrections made on the lead reach its admission case until the family sends the form.
-- A case that is opened again takes the year from the lead as well.
GRANT UPDATE(student,guardian,phone,email,grade,year) ON campus.onboardings TO campus_api;

-- The reference of a lead's admission case while it is under way, or '' in the moment after Win
-- before the automation has opened it. NULL when nothing is under way.
CREATE FUNCTION campus.open_case(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(
  (SELECT o.reference FROM campus.onboardings o WHERE o.school_id=campus.school_ctx() AND o.lead_id=target
    AND o.state NOT IN ('Completed','Cancelled','Rejected')),
  (SELECT '' FROM campus.workflow_events w WHERE w.school_id=campus.school_ctx() AND w.subject_id=target
    AND w.workflow='student-onboarding' AND w.kind='lead.won' AND w.processed IS NULL LIMIT 1))
$$;

-- A lead for the same child that is still in the CRM, whoever owns it. Staff who may only open their
-- own leads learn that it exists and who has it, and nothing else.
CREATE FUNCTION campus.lead_twin(child text, mobile text, mail text, except_id uuid)
RETURNS TABLE(id uuid, student text, stage text, created timestamptz, owner text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT CASE WHEN c.owner=campus.user_ctx() OR campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','Counsellor','Viewer'])
   THEN e.id END,e.student,e.stage,e.created,coalesce(m.display_name,c.owner)
 FROM campus.enquiries e JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
 LEFT JOIN campus.memberships m ON (m.school_id,m.user_id)=(c.school_id,c.owner)
 WHERE e.school_id=campus.school_ctx() AND e.stage<>'Lost' AND lower(btrim(e.student))=lower(btrim(child))
  AND e.id IS DISTINCT FROM except_id
  AND campus.has_role(ARRAY['Admin','CRM Admin','CRM Manager','CRM User','Counsellor','Viewer'])
  AND ((mobile<>'' AND e.phone=mobile) OR (mail<>'' AND lower(c.email)=lower(mail)))
 ORDER BY e.updated DESC LIMIT 1
$$;
REVOKE ALL ON FUNCTION campus.open_case(uuid),campus.lead_twin(text,text,text,uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.open_case(uuid),campus.lead_twin(text,text,text,uuid) TO campus_api;

-- Saves a captured lead. The caller validates the fields.
-- via 'Form' needs the form open; 'Webhook' needs the school's key; 'Hook' runs only inside a verified provider hook.
-- A child who already has an open lead is not added twice: its owner is told the family enquired again.
-- Another child of the same family is a new lead, which goes to the same owner.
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
  label := data->>'source'||CASE WHEN data->>'campaign'<>'' THEN ' · '||(data->>'campaign') ELSE '' END
   ||CASE WHEN data->>'note'<>'' THEN ' · “'||left(regexp_replace(data->>'note','\s+',' ','g'),120)||'”' ELSE '' END;
  INSERT INTO campus.events(school_id,enquiry_id,actor,action)
   VALUES(target,found_id,'staff-'||target,left('Enquired again · '||label,200));
  PERFORM campus.alert_staff(target,who,'Repeat',found_id,
   'Enquired again ('||label||'): '||campus.lead_label(target,found_id));
  RETURN QUERY SELECT found_id,false;
  RETURN;
 END IF;
 INSERT INTO campus.enquiries(school_id,id,student,guardian,phone,grade,source,note,stage,profile,utm_source,utm_medium)
 VALUES(target,lead_id,data->>'student',data->>'guardian',data->>'phone',(data->>'grade')::int,data->>'source',
  data->>'note','New',
  jsonb_build_object('birthDate','','previousSchool','','academicYear','','relationship','','alternatePhone','',
   'city','','address','','temperature','Unrated','campaign',left(data->>'campaign',120),'interests',''),
  left(data->>'utmSource',100),left(data->>'utmMedium',100));
 IF data->>'email'<>'' THEN
  UPDATE campus.contacts SET email=left(data->>'email',200) WHERE school_id=target AND lead=lead_id;
 END IF;
 INSERT INTO campus.events(school_id,enquiry_id,actor,action)
  VALUES(target,lead_id,'staff-'||target,left('Lead captured · '||(data->>'source'),200));
 RETURN QUERY SELECT lead_id,true;
END $$;
