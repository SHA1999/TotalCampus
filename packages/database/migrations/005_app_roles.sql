-- Preserve the legacy CRM write tier for assignment triggers and delivery rechecks.
ALTER TABLE campus.memberships ADD COLUMN profiles text[]
 CHECK (profiles IS NULL OR (cardinality(profiles) BETWEEN 1 AND 19 AND profiles <@ ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor','ERP Admin','Education User','Accounts Manager','Accounts User','Moderator','Course Creator','Batch Evaluator','LMS Student','HR Manager','HR User','Leave Approver','Employee']));
DROP FUNCTION campus.save_staff(text,text,text,boolean,text);
CREATE FUNCTION campus.save_staff(login text, display text, requested text[], enabled boolean, hashed text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT EXISTS (SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
    AND user_id=campus.user_ctx() AND active AND access_role='Admin')
    OR login=campus.user_ctx() OR login='staff-'||campus.school_ctx() THEN
    RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.memberships AS m(school_id,user_id,display_name,access_role,profiles,active,password_hash)
 VALUES(campus.school_ctx(),login,display,
   CASE WHEN 'Admin'=ANY(requested) THEN 'Admin'
        WHEN requested && ARRAY['CRM Admin','CRM Manager','Counsellor','CRM User'] THEN 'Counsellor'
        ELSE 'Viewer' END,requested,enabled,hashed)
 ON CONFLICT(school_id,user_id) DO UPDATE SET display_name=display,access_role=excluded.access_role,profiles=requested,
    active=enabled,password_hash=coalesce(hashed,m.password_hash),revision=m.revision+1;
END $$;

CREATE FUNCTION campus.app_directory() RETURNS TABLE(login text, profiles text[], contractor boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id, CASE WHEN a.access_role='Admin' THEN coalesce(m.profiles,ARRAY[m.access_role]) END,
  coalesce('CRM Contractor'=ANY(m.profiles),false)
 FROM campus.memberships m JOIN campus.memberships a ON a.school_id=m.school_id
 WHERE m.school_id=campus.school_ctx() AND a.user_id=campus.user_ctx() AND a.active
 AND (a.access_role='Admin' OR m.profiles IS NULL OR m.profiles && ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor'])
$$;
REVOKE ALL ON FUNCTION campus.app_directory(),campus.save_staff(text,text,text[],boolean,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.app_directory(),campus.save_staff(text,text,text[],boolean,text) TO campus_api;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['templates','rules','preferences','custom_fields'] LOOP
  EXECUTE format('CREATE POLICY crm_manager ON campus.%I TO campus_api USING (
    school_id=campus.school_ctx() AND EXISTS(SELECT FROM campus.memberships WHERE ''CRM Admin''=ANY(profiles)))',t);
 END LOOP;
END $$;

-- A sales user has access to their own contacts and the underlying lead records.
CREATE FUNCTION campus.own_contacts_only() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE 'CRM User'=ANY(profiles)
 AND NOT profiles && ARRAY['Admin','CRM Admin','CRM Manager','Counsellor'])
$$;
REVOKE ALL ON FUNCTION campus.own_contacts_only() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.own_contacts_only() TO campus_api;
CREATE POLICY assigned_contacts ON campus.contacts AS RESTRICTIVE TO campus_api
 USING (NOT (SELECT campus.own_contacts_only()) OR owner=campus.user_ctx());
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['tasks','interactions','media','deals'] LOOP
  EXECUTE format('CREATE POLICY assigned_leads ON campus.%I AS RESTRICTIVE TO campus_api
    USING (NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.contacts c WHERE c.lead=%I.lead))',t,t);
 END LOOP;
END $$;
CREATE FUNCTION campus.assign_creator() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 IF current_user='campus_api' AND campus.own_contacts_only() THEN NEW.owner:=campus.user_ctx(); END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER assign_creator BEFORE INSERT ON campus.contacts
 FOR EACH ROW EXECUTE FUNCTION campus.assign_creator();
