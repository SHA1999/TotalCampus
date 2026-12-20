-- Lead capture: a public enquiry form, ad lead webhooks, missed calls and new WhatsApp numbers.

-- Where a lead came from, as the ad or link reported it.
ALTER TABLE campus.enquiries
 ADD COLUMN utm_source text NOT NULL DEFAULT '' CHECK(length(utm_source)<=100),
 ADD COLUMN utm_medium text NOT NULL DEFAULT '' CHECK(length(utm_medium)<=100);

-- Lead capture settings live with the other CRM settings. The webhook key is stored only as a hash.
ALTER TABLE campus.crm_settings
 ADD COLUMN capture_open boolean NOT NULL DEFAULT false,
 ADD COLUMN capture_grades integer[] NOT NULL DEFAULT '{1,2,3,4,5,6,7,8,9,10,11,12}'
  CHECK(cardinality(capture_grades)>0 AND capture_grades <@ ARRAY[1,2,3,4,5,6,7,8,9,10,11,12]),
 ADD COLUMN capture_intro text NOT NULL DEFAULT '' CHECK(length(capture_intro)<=500),
 ADD COLUMN capture_key text;
REVOKE SELECT ON campus.crm_settings FROM campus_api;
GRANT SELECT(school_id,business_hours,days,opens,closes,version,capture_open,capture_grades,capture_intro)
 ON campus.crm_settings TO campus_api;

ALTER TABLE campus.staff_alerts DROP CONSTRAINT staff_alerts_kind_check;
ALTER TABLE campus.staff_alerts ADD CONSTRAINT staff_alerts_kind_check
 CHECK(kind IN ('Assigned','Reply','Task','Overdue','Escalated','Visit','Repeat'));

-- Whether a CRM admin has created a webhook key yet.
CREATE FUNCTION campus.capture_key_set() RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT capture_key IS NOT NULL FROM campus.crm_settings WHERE school_id=campus.school_ctx()),false)
$$;
REVOKE ALL ON FUNCTION campus.capture_key_set() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.capture_key_set() TO campus_api;

-- Replaces the webhook key. The caller generates it and shows it once.
CREATE FUNCTION campus.set_capture_key(key text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.has_role(ARRAY['Admin','CRM Admin']) OR campus.school_ctx() IS NULL THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 IF key !~ '^[0-9a-f]{40}$' THEN RAISE EXCEPTION 'Invalid key' USING ERRCODE='22023'; END IF;
 INSERT INTO campus.crm_settings(school_id,capture_key) VALUES(campus.school_ctx(),encode(sha256(convert_to(key,'UTF8')),'hex'))
 ON CONFLICT(school_id) DO UPDATE SET capture_key=EXCLUDED.capture_key,version=campus.crm_settings.version+1;
END $$;
REVOKE ALL ON FUNCTION campus.set_capture_key(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.set_capture_key(text) TO campus_api;

-- What the public enquiry form shows.
CREATE FUNCTION campus.capture_form(target text)
RETURNS TABLE(school text, open boolean, grades integer[], intro text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.name,coalesce(c.capture_open,false),coalesce(c.capture_grades,'{}'),coalesce(c.capture_intro,'')
 FROM campus.schools s LEFT JOIN campus.crm_settings c ON c.school_id=s.id WHERE s.id=target
$$;

-- Saves a captured lead. The caller validates the fields.
-- via 'Form' needs the form open; 'Webhook' needs the school's key; 'Hook' runs only inside a verified provider hook.
-- A family that already has an open lead is not added twice: its owner is told they enquired again.
CREATE FUNCTION campus.capture_lead(target text, lead_id uuid, data jsonb, via text, key text)
RETURNS TABLE(id uuid, created boolean)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE s campus.crm_settings; found_id uuid; who text; label text;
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
 SELECT e.id,c.owner INTO found_id,who FROM campus.enquiries e
  JOIN campus.contacts c ON (c.school_id,c.lead)=(e.school_id,e.id)
  WHERE e.school_id=target AND e.stage NOT IN ('Admitted','Lost')
   AND ((data->>'phone'<>'' AND e.phone=data->>'phone') OR (data->>'email'<>'' AND lower(c.email)=lower(data->>'email')))
  ORDER BY e.created LIMIT 1;
 IF found_id IS NOT NULL THEN
  label := data->>'source'||CASE WHEN data->>'campaign'<>'' THEN ' · '||(data->>'campaign') ELSE '' END;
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
REVOKE ALL ON FUNCTION campus.capture_form(text),campus.capture_lead(text,uuid,jsonb,text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.capture_form(text),campus.capture_lead(text,uuid,jsonb,text,text) TO campus_api;

-- Lets an ad platform's test button check the key without saving a lead.
CREATE FUNCTION campus.capture_key_valid(target text, key text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce((SELECT capture_key=encode(sha256(convert_to(key,'UTF8')),'hex')
  FROM campus.crm_settings WHERE school_id=target),false)
$$;
REVOKE ALL ON FUNCTION campus.capture_key_valid(text,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.capture_key_valid(text,text) TO campus_api;
