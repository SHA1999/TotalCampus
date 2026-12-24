-- Adding many leads or students at once stays quick.

-- One lookup by key at a time. The three-table join of 068 read whole tables when many students were
-- added in one go, before PostgreSQL had counted the new rows.
CREATE OR REPLACE FUNCTION campus.enrolment_branch() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE origin uuid; lead uuid;
BEGIN
 IF NEW.branch_id IS NULL AND NEW.previous_id IS NOT NULL THEN
  SELECT p.branch_id INTO NEW.branch_id FROM campus.annual_enrolments p
   WHERE p.school_id=NEW.school_id AND p.id=NEW.previous_id;
 END IF;
 IF NEW.branch_id IS NULL THEN
  SELECT s.origin_enrolment_id INTO origin FROM campus.students s WHERE s.school_id=NEW.school_id AND s.id=NEW.student_id;
  SELECT x.enquiry_id INTO lead FROM campus.enrolments x WHERE x.school_id=NEW.school_id AND x.id=origin;
  SELECT e.branch_id INTO NEW.branch_id FROM campus.enquiries e WHERE e.school_id=NEW.school_id AND e.id=lead;
 END IF;
 IF NEW.branch_id IS NULL THEN
  SELECT b.id INTO NEW.branch_id FROM campus.branches b WHERE b.school_id=NEW.school_id AND b.main;
 END IF;
 RETURN NEW;
END $$;

-- Whether somebody can be given a lead today: the people of lead_load() who are neither away nor on leave.
CREATE FUNCTION campus.takes_leads_today(target text, who text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships m WHERE m.school_id=target AND m.user_id=who AND m.active AND m.access_role<>'Viewer'
  AND NOT coalesce(m.away_until>=(now() AT TIME ZONE 'Asia/Kolkata')::date,false)
  AND NOT EXISTS(SELECT FROM campus.employees w JOIN campus.staff_leave v ON (v.school_id,v.employee_id)=(w.school_id,w.id)
    WHERE w.school_id=target AND w.login=who AND v.status='Approved'
    AND (now() AT TIME ZONE 'Asia/Kolkata')::date BETWEEN v.from_day AND v.to_day))
$$;
REVOKE ALL ON FUNCTION campus.takes_leads_today(text,text) FROM PUBLIC;

-- Looking for a brother or sister counted every open lead of every counsellor, for each new lead.
-- It only needs to know whether the counsellor of the family is there.
DO $$
DECLARE r record; body text;
BEGIN
 SELECT pg_get_functiondef(p.oid) INTO STRICT body FROM pg_proc p
  WHERE p.pronamespace='campus'::regnamespace AND p.proname='pick_owner';
 FOR r IN SELECT * FROM (VALUES
  ('   JOIN campus.lead_load(target) l ON l.login=k.owner'||chr(10),''),
  (' AND NOT l.away AND NOT l.on_leave'||chr(10)||'   ORDER BY o.created DESC',
   ' AND campus.takes_leads_today(target,k.owner)'||chr(10)||'   ORDER BY o.created DESC')
 ) x(old,new) LOOP
  IF length(body)-length(replace(body,r.old,''))<>length(r.old) THEN RAISE EXCEPTION 'Cannot update pick_owner'; END IF;
  body := replace(body,r.old,r.new);
 END LOOP;
 EXECUTE body;
END $$;
