-- What a staff member studied and did before, their documents and contracts, and their promotions and transfers.

CREATE TABLE campus.employee_background (
  school_id text NOT NULL, employee_id uuid NOT NULL,
  -- Each with its level, name, institution, year and result.
  qualifications jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(qualifications)='array' AND jsonb_array_length(qualifications)<=15),
  -- Earlier jobs, each with the employer, role, first and last day, and whether it was teaching.
  jobs jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(jobs)='array' AND jsonb_array_length(jobs)<=20),
  -- Subjects this person is qualified to teach.
  subjects jsonb NOT NULL DEFAULT '[]' CHECK(jsonb_typeof(subjects)='array' AND jsonb_array_length(subjects)<=15),
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,employee_id),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees
);

-- A contract, certificate or other paper. The file itself is encrypted in object storage, and may be missing
-- when only the dates matter.
CREATE TABLE campus.employee_documents (
  school_id text NOT NULL, id uuid NOT NULL, employee_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Employment contract','Offer letter','Identity proof','Address proof',
   'Qualification certificate','Experience certificate','Police verification','Medical certificate','Other')),
  title text NOT NULL CHECK(length(title) BETWEEN 2 AND 100),
  starts date, ends date,
  -- The person sees it in My HR.
  shared boolean NOT NULL DEFAULT false,
  -- The document that this one takes over from. That one no longer needs a reminder.
  renews uuid,
  file_name text CHECK(length(file_name) BETWEEN 1 AND 160),
  file_kind text CHECK(file_kind IN ('application/pdf','image/png','image/jpeg')),
  bytes integer CHECK(bytes BETWEEN 1 AND 5000000), sha256 text CHECK(length(sha256)=64), object_key text,
  version integer NOT NULL DEFAULT 1, created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id), UNIQUE(school_id,renews),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees,
  FOREIGN KEY(school_id,renews) REFERENCES campus.employee_documents,
  CHECK(ends>=starts), CHECK(renews<>id),
  CHECK(num_nulls(file_name,file_kind,bytes,sha256,object_key) IN (0,5))
);
CREATE INDEX employee_document_list ON campus.employee_documents(school_id,employee_id);
CREATE INDEX employee_document_ends ON campus.employee_documents(school_id,ends) WHERE ends IS NOT NULL;

-- A promotion, a transfer or a new role, with what it was before and after.
CREATE TABLE campus.employee_moves (
  school_id text NOT NULL, id uuid NOT NULL, employee_id uuid NOT NULL,
  kind text NOT NULL CHECK(kind IN ('Promotion','Transfer','Role change')),
  effective date NOT NULL,
  from_role text NOT NULL, to_role text NOT NULL,
  from_department text NOT NULL, to_department text NOT NULL,
  -- Null means the whole school.
  from_branch uuid, to_branch uuid,
  note text NOT NULL DEFAULT '' CHECK(length(note)<=300),
  actor text NOT NULL DEFAULT campus.user_ctx(), created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,employee_id) REFERENCES campus.employees,
  FOREIGN KEY(school_id,from_branch) REFERENCES campus.branches,
  FOREIGN KEY(school_id,to_branch) REFERENCES campus.branches,
  CHECK((from_role,from_department,from_branch) IS DISTINCT FROM (to_role,to_department,to_branch))
);
CREATE INDEX employee_move_list ON campus.employee_moves(school_id,employee_id,effective DESC);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['employee_background','employee_documents','employee_moves'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
  EXECUTE format('CREATE POLICY manager_access ON campus.%I TO campus_api
   USING (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))
   WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.hr_manager()))',t);
  EXECUTE format('CREATE POLICY own_branches ON campus.%I AS RESTRICTIVE TO campus_api
   USING((SELECT campus.my_branches()) IS NULL OR employee_id IN (SELECT campus.my_staff()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['employee_background','employee_moves'] LOOP
  EXECUTE format('CREATE POLICY staff_read ON campus.%I FOR SELECT TO campus_api
   USING (school_id=campus.school_ctx() AND ((SELECT campus.hr_staff()) OR campus.own_employee(employee_id)))',t);
 END LOOP;
END $$;
CREATE POLICY own_read ON campus.employee_documents FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND shared AND campus.own_employee(employee_id));
GRANT SELECT,INSERT ON campus.employee_background TO campus_api;
GRANT UPDATE(qualifications,jobs,subjects,version) ON campus.employee_background TO campus_api;
GRANT SELECT,INSERT,DELETE ON campus.employee_documents TO campus_api;
GRANT UPDATE(kind,title,starts,ends,shared,renews,file_name,file_kind,bytes,sha256,object_key,version)
 ON campus.employee_documents TO campus_api;
GRANT SELECT,INSERT,DELETE ON campus.employee_moves TO campus_api;

CREATE TRIGGER queue_object_deletion AFTER DELETE OR UPDATE OF object_key ON campus.employee_documents
 FOR EACH ROW WHEN (OLD.object_key IS NOT NULL) EXECUTE FUNCTION campus.queue_object_deletion();
CREATE TRIGGER audit_private_change AFTER INSERT OR UPDATE ON campus.employee_background
 FOR EACH ROW EXECUTE FUNCTION campus.audit_private_change();
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.employee_moves
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

-- The audit log names the document and what changed. The record is the staff member.
CREATE FUNCTION campus.audit_staff_document() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r campus.employee_documents := coalesce(NEW,OLD); d jsonb;
BEGIN
 d := jsonb_build_object('document',r.kind||': '||r.title);
 IF TG_OP='UPDATE' THEN
  SELECT d||coalesce(jsonb_object_agg(CASE n.key WHEN 'sha256' THEN 'file' ELSE n.key END,'Changed'),'{}') INTO d
   FROM jsonb_each(to_jsonb(NEW)) n
   WHERE n.key IN ('kind','title','starts','ends','shared','sha256') AND n.value IS DISTINCT FROM to_jsonb(OLD)->n.key;
  IF d-'document'='{}' THEN RETURN NULL; END IF;
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record,detail)
 VALUES(r.school_id,campus.user_ctx(),'Record',CASE TG_OP WHEN 'INSERT' THEN 'Created' WHEN 'UPDATE' THEN 'Changed' ELSE 'Deleted' END,
  'employee_documents',r.employee_id::text,d);
 RETURN NULL;
END $$;
CREATE TRIGGER audit_staff_document AFTER INSERT OR UPDATE OR DELETE ON campus.employee_documents
 FOR EACH ROW EXECUTE FUNCTION campus.audit_staff_document();

-- Opening the file of somebody else is written down, in the transaction that reads it.
CREATE FUNCTION campus.log_staff_document_seen(document uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE r campus.employee_documents;
BEGIN
 SELECT * INTO r FROM campus.employee_documents WHERE school_id=campus.school_ctx() AND id=document;
 IF r.id IS NOT NULL AND r.shared AND campus.own_employee(r.employee_id) THEN RETURN; END IF;
 IF r.id IS NULL OR NOT campus.hr_manager()
   OR NOT (campus.my_branches() IS NULL OR r.employee_id IN (SELECT campus.my_staff())) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.audit_log(school_id,actor,category,action,entity,record,detail)
 VALUES(r.school_id,campus.user_ctx(),'Record','Viewed','employee_documents',r.employee_id::text,
  jsonb_build_object('document',r.kind||': '||r.title));
END $$;
REVOKE ALL ON FUNCTION campus.audit_staff_document(),campus.log_staff_document_seen(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.log_staff_document_seen(uuid) TO campus_api;
