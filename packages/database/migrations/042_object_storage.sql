-- File contents move to object storage. PostgreSQL keeps the metadata and the object's key.
-- Existing bytes stay readable in payload until pnpm storage:move has copied them out.
DO $$
DECLARE c text;
BEGIN
 SELECT conname INTO STRICT c FROM pg_constraint WHERE conrelid='campus.onboarding_documents'::regclass
  AND contype='c' AND pg_get_constraintdef(oid) LIKE '%payload%';
 EXECUTE format('ALTER TABLE campus.onboarding_documents DROP CONSTRAINT %I',c);
END $$;
-- A key always starts with the row's own school, area and record, so no row can point at another's object.
ALTER TABLE campus.media ALTER COLUMN payload DROP NOT NULL, ADD COLUMN object_key text UNIQUE,
 ADD CONSTRAINT stored_once CHECK(num_nonnulls(payload,object_key)=1),
 ADD CONSTRAINT own_object CHECK(starts_with(object_key,school_id||'/crm/'||id||'/'));
ALTER TABLE campus.learning_file_parts ALTER COLUMN payload DROP NOT NULL, ADD COLUMN object_key text UNIQUE,
 ADD CONSTRAINT stored_once CHECK(num_nonnulls(payload,object_key)=1),
 ADD CONSTRAINT own_object CHECK(starts_with(object_key,school_id||'/learning/'||file_id||'/'));
ALTER TABLE campus.onboarding_documents ADD COLUMN object_key text UNIQUE,
 ADD CONSTRAINT stored_once CHECK(num_nonnulls(payload,object_key)=CASE WHEN purged IS NULL THEN 1 ELSE 0 END),
 ADD CONSTRAINT own_object CHECK(starts_with(object_key,school_id||'/onboarding/'||id||'/'));

-- The API can no longer write file contents to the database.
-- Merging two leads still moves their files to the kept lead, and a retention date can still change.
REVOKE INSERT,UPDATE ON campus.media FROM campus_api;
GRANT UPDATE(lead,expires) ON campus.media TO campus_api;
GRANT INSERT(school_id,id,lead,call_id,filename,kind,bytes,object_key,expires) ON campus.media TO campus_api;
REVOKE INSERT(payload) ON campus.learning_file_parts FROM campus_api;
GRANT INSERT(object_key) ON campus.learning_file_parts TO campus_api;
REVOKE INSERT(payload) ON campus.onboarding_documents FROM campus_api;
GRANT INSERT(object_key),UPDATE(object_key) ON campus.onboarding_documents TO campus_api;

-- Objects whose row is gone. The worker deletes them from the store after the transaction commits.
CREATE TABLE campus.object_deletions (
  school_id text NOT NULL REFERENCES campus.schools, object_key text PRIMARY KEY,
  queued timestamptz NOT NULL DEFAULT now(),
  attempts integer NOT NULL DEFAULT 0, retry_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX due_object_deletions ON campus.object_deletions(school_id,retry_at);
ALTER TABLE campus.object_deletions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.object_deletions FORCE ROW LEVEL SECURITY;
CREATE POLICY worker_deletions ON campus.object_deletions TO campus_worker
 USING (school_id=campus.school_ctx()) WITH CHECK (school_id=campus.school_ctx());
GRANT SELECT,DELETE,UPDATE(attempts,retry_at) ON campus.object_deletions TO campus_worker;

CREATE FUNCTION campus.queue_object_deletion() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF TG_OP='DELETE' OR NEW.object_key IS DISTINCT FROM OLD.object_key THEN
  INSERT INTO campus.object_deletions(school_id,object_key) VALUES(OLD.school_id,OLD.object_key)
   ON CONFLICT DO NOTHING;
 END IF;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.queue_object_deletion() FROM PUBLIC;
DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['media','learning_file_parts','onboarding_documents'] LOOP
  EXECUTE format('CREATE TRIGGER queue_object_deletion AFTER DELETE OR UPDATE OF object_key ON campus.%I
   FOR EACH ROW WHEN (OLD.object_key IS NOT NULL) EXECUTE FUNCTION campus.queue_object_deletion()',t);
 END LOOP;
END $$;
