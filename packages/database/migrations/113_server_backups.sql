-- Copies of a school server's database in any S3 store, and a choice of the store for its files. The portal keeps
-- the keys encrypted, because they are what brings a school back when its server is lost. See docs/backups.md.

ALTER TABLE campus.fleet_servers
 -- Where the bucket for the files is, in words.
 ADD COLUMN files_place text CHECK (length(files_place) <= 200),
 -- What the agent last said about its copies.
 ADD COLUMN copies jsonb;
GRANT SELECT(files_place,copies), INSERT(files_place) ON campus.fleet_servers TO campus_api;

CREATE TABLE campus.fleet_backups (
  server_id uuid PRIMARY KEY REFERENCES campus.fleet_servers,
  -- Another one after each change. The agent says which it has.
  revision uuid NOT NULL,
  active boolean NOT NULL DEFAULT true,
  kind text NOT NULL CHECK (length(kind) <= 20),
  region text NOT NULL CHECK (length(region) <= 40),
  account text NOT NULL CHECK (length(account) <= 60),
  endpoint text NOT NULL CHECK (length(endpoint) <= 200),
  bucket text NOT NULL CHECK (length(bucket) <= 63),
  keep_days int NOT NULL CHECK (keep_days BETWEEN 7 AND 365),
  -- The keys of the store and the one that the copies are encrypted with, encrypted by the API.
  sealed text NOT NULL,
  changed timestamptz NOT NULL DEFAULT now()
);
ALTER TABLE campus.fleet_backups ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.fleet_backups FORCE ROW LEVEL SECURITY;
CREATE POLICY team_reads ON campus.fleet_backups FOR SELECT TO campus_api
 USING ((SELECT campus.platform_role()) IS NOT NULL);
CREATE POLICY owner_adds ON campus.fleet_backups FOR INSERT TO campus_api
 WITH CHECK ((SELECT campus.platform_role())='Owner');
CREATE POLICY owner_changes ON campus.fleet_backups FOR UPDATE TO campus_api
 USING ((SELECT campus.platform_role())='Owner') WITH CHECK ((SELECT campus.platform_role())='Owner');
GRANT SELECT(server_id,revision,active,kind,region,account,endpoint,bucket,keep_days,changed),
 INSERT(server_id,revision,active,kind,region,account,endpoint,bucket,keep_days,sealed),
 UPDATE(revision,active,kind,region,account,endpoint,bucket,keep_days,sealed,changed)
 ON campus.fleet_backups TO campus_api;

-- The keys, for an owner who looks after a lost server and for the server itself.
CREATE FUNCTION campus.fleet_backup_keys(target uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.platform_role() IS DISTINCT FROM 'Owner' THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 RETURN (SELECT sealed FROM campus.fleet_backups WHERE server_id=target);
END $$;
CREATE FUNCTION campus.fleet_backup() RETURNS TABLE(revision uuid, active boolean, sealed text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.fleet_agent() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY SELECT b.revision,b.active,b.sealed FROM campus.fleet_backups b
  WHERE b.server_id=campus.fleet_agent();
END $$;
REVOKE ALL ON FUNCTION campus.fleet_backup_keys(uuid), campus.fleet_backup() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.fleet_backup_keys(uuid), campus.fleet_backup() TO campus_api;

-- As in migration 111, with the copies.
CREATE OR REPLACE FUNCTION campus.fleet_heard(report jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.fleet_servers SET seen=now(),agent=report->>'agent',release=report->>'release',
  previous=report->>'previous',slot=report->>'slot',migration=(report->>'migration')::int,
  oldest=(report->>'oldest')::int,healthy=(report->>'healthy')::boolean,checks=report->'checks',
  disk_free=(report->>'diskFree')::int,memory_free=(report->>'memoryFree')::int,
  backup_at=(report->>'backupAt')::timestamptz,copies=report->'copies',
  running=(SELECT array_agg(x) FROM jsonb_array_elements_text(
   CASE jsonb_typeof(report->'apps') WHEN 'array' THEN report->'apps' ELSE '[]' END) x)
 WHERE id=campus.fleet_agent()
$$;
