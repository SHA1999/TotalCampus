-- Every CSV download is for administrators, and is written to the audit log with the address it came from.

ALTER TABLE campus.audit_log
 ADD COLUMN ip inet,
 DROP CONSTRAINT audit_log_category_check,
 ADD CONSTRAINT audit_log_category_check CHECK (category IN ('Sign-in','Account','Record','Download'));

-- The role is checked here too, so a download can't be logged, or run, for anyone else.
CREATE FUNCTION campus.log_download(kind text, total integer, filters text, address inet) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE allowed text[];
BEGIN
 allowed := CASE
  WHEN kind='Audit log' THEN ARRAY['Admin']
  WHEN kind IN ('Leads','Lead report','Rows to fix') THEN ARRAY['Admin','CRM Admin'] END;
 IF campus.school_ctx() IS NULL OR allowed IS NULL OR NOT campus.has_role(allowed) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,detail,ip)
 VALUES(campus.school_ctx(),campus.user_ctx(),'Download','Downloaded',kind,
  jsonb_build_object('rows',total,'filters',left(filters,200)),address);
END $$;
REVOKE ALL ON FUNCTION campus.log_download(text,integer,text,inet) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.log_download(text,integer,text,inet) TO campus_api;

-- Replaced by the function above. It kept no address.
DROP FUNCTION campus.log_lead_download(integer,text);
