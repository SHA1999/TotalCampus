-- The servers that run CampusWeave and how a new release reaches them, one group after another.
-- The portal never connects to a server. An agent on each server asks for its work, signs every request
-- with its own key and only installs a release that carries the signature of the company's release key.

CREATE TABLE campus.fleet_releases (
  version text PRIMARY KEY CHECK (version ~ '^(0|[1-9][0-9]*)(\.(0|[1-9][0-9]*)){2}$' AND length(version) <= 20),
  -- The signed text, byte for byte. The columns below repeat what it says.
  manifest text NOT NULL CHECK (length(manifest) <= 4000),
  signature text NOT NULL CHECK (signature ~ '^[A-Za-z0-9_-]{86}$'),
  commit text NOT NULL,
  -- The last database change it brings, and how old a release may be to work on the database afterwards.
  migration integer NOT NULL,
  oldest integer NOT NULL CHECK (oldest <= migration),
  built timestamptz NOT NULL,
  notes text NOT NULL DEFAULT '' CHECK (length(notes) <= 1000),
  -- Why nobody may install it any more.
  withdrawn text CHECK (length(withdrawn) BETWEEN 3 AND 200),
  added timestamptz NOT NULL DEFAULT now()
);

CREATE TABLE campus.fleet_servers (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 60),
  environment text NOT NULL CHECK (environment IN ('Test','Live')),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 200),
  -- Hours in India when an update may start.
  window_from integer CHECK (window_from BETWEEN 0 AND 23),
  window_hours integer CHECK (window_hours BETWEEN 1 AND 23),
  hold_until date,
  hold_reason text NOT NULL DEFAULT '' CHECK (length(hold_reason) <= 200),
  retired boolean NOT NULL DEFAULT false,
  version integer NOT NULL DEFAULT 1,
  -- Only the hash of the code that joins an agent. It works once, for an hour.
  code_hash text,
  code_until timestamptz,
  public_key text,
  -- The moment inside the last signed request, in milliseconds. An older one is a copy and is refused.
  stamp bigint NOT NULL DEFAULT 0,
  -- What the agent last said.
  seen timestamptz,
  agent text,
  release text,
  previous text,
  slot text CHECK (slot IN ('blue','green')),
  migration integer,
  oldest integer,
  healthy boolean,
  checks jsonb NOT NULL DEFAULT '[]',
  disk_free integer,
  memory_free integer,
  backup_at timestamptz,
  CHECK ((window_from IS NULL) = (window_hours IS NULL))
);
CREATE UNIQUE INDEX fleet_server_name ON campus.fleet_servers (lower(name)) WHERE NOT retired;

-- Which server a school is on. Several small schools can share one, and a large school has its own.
CREATE TABLE campus.fleet_schools (
  school_id text PRIMARY KEY REFERENCES campus.schools CHECK (school_id <> 'platform'),
  server_id uuid NOT NULL REFERENCES campus.fleet_servers
);
CREATE INDEX fleet_schools_server ON campus.fleet_schools (server_id);

CREATE TABLE campus.fleet_rollouts (
  id uuid PRIMARY KEY,
  kind text NOT NULL CHECK (kind IN ('Update','Rollback')),
  release text NOT NULL REFERENCES campus.fleet_releases,
  status text NOT NULL CHECK (status IN ('Waiting','Running','Paused','Done','Cancelled')),
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 200),
  observe integer NOT NULL CHECK (observe BETWEEN 0 AND 1440),
  asked_by text NOT NULL,
  asked_at timestamptz NOT NULL DEFAULT now(),
  approved_by text,
  version integer NOT NULL DEFAULT 1
);
CREATE INDEX fleet_rollouts_recent ON campus.fleet_rollouts (asked_at DESC);

CREATE TABLE campus.fleet_jobs (
  id uuid PRIMARY KEY,
  rollout_id uuid NOT NULL REFERENCES campus.fleet_rollouts,
  server_id uuid NOT NULL REFERENCES campus.fleet_servers,
  wave integer NOT NULL CHECK (wave BETWEEN 1 AND 9),
  from_release text,
  status text NOT NULL DEFAULT 'Queued' CHECK (status IN ('Queued','Running','Done','Failed','Skipped')),
  started timestamptz,
  finished timestamptz,
  -- An agent that says nothing until then has lost the job. Every report moves it on.
  lease timestamptz,
  steps jsonb NOT NULL DEFAULT '[]',
  error text NOT NULL DEFAULT '' CHECK (length(error) <= 200),
  UNIQUE (rollout_id, server_id),
  CHECK ((status='Running') = (lease IS NOT NULL))
);
CREATE UNIQUE INDEX fleet_one_at_a_time ON campus.fleet_jobs (server_id) WHERE status='Running';
CREATE INDEX fleet_jobs_server ON campus.fleet_jobs (server_id);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['fleet_releases','fleet_servers','fleet_schools','fleet_rollouts','fleet_jobs'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY team_reads ON campus.%I FOR SELECT TO campus_api
   USING ((SELECT campus.platform_role()) IS NOT NULL)', t);
 END LOOP;
 -- Only an owner decides which servers and releases exist.
 FOREACH t IN ARRAY ARRAY['fleet_releases','fleet_servers'] LOOP
  EXECUTE format('CREATE POLICY owner_adds ON campus.%I FOR INSERT TO campus_api
   WITH CHECK ((SELECT campus.platform_role())=''Owner'')', t);
  EXECUTE format('CREATE POLICY owner_changes ON campus.%I FOR UPDATE TO campus_api
   USING ((SELECT campus.platform_role())=''Owner'') WITH CHECK ((SELECT campus.platform_role())=''Owner'')', t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['fleet_rollouts','fleet_jobs'] LOOP
  EXECUTE format('CREATE POLICY manager_adds ON campus.%I FOR INSERT TO campus_api
   WITH CHECK ((SELECT campus.platform_manager()))', t);
  EXECUTE format('CREATE POLICY manager_changes ON campus.%I FOR UPDATE TO campus_api
   USING ((SELECT campus.platform_manager())) WITH CHECK ((SELECT campus.platform_manager()))', t);
 END LOOP;
END $$;
CREATE POLICY owner_places ON campus.fleet_schools FOR ALL TO campus_api
 USING ((SELECT campus.platform_role())='Owner') WITH CHECK ((SELECT campus.platform_role())='Owner');

-- Nobody can write what an agent reports, and nobody reads the hash of a code.
GRANT SELECT, INSERT(version,manifest,signature,commit,migration,oldest,built,notes), UPDATE(withdrawn)
 ON campus.fleet_releases TO campus_api;
GRANT SELECT(id,name,environment,address,window_from,window_hours,hold_until,hold_reason,retired,version,public_key,
  seen,agent,release,previous,slot,migration,oldest,healthy,checks,disk_free,memory_free,backup_at),
 INSERT(id,name,environment,address,window_from,window_hours,hold_until,hold_reason),
 UPDATE(name,environment,address,window_from,window_hours,hold_until,hold_reason,retired,version,code_hash,code_until,public_key)
 ON campus.fleet_servers TO campus_api;
GRANT SELECT, INSERT, DELETE ON campus.fleet_schools TO campus_api;
GRANT SELECT, INSERT(id,kind,release,status,reason,observe,asked_by), UPDATE(status,reason,approved_by,version)
 ON campus.fleet_rollouts TO campus_api;
GRANT SELECT, INSERT(id,rollout_id,server_id,wave,from_release), UPDATE(status,started,finished,error)
 ON campus.fleet_jobs TO campus_api;

-- An update of a live server starts as Waiting, and only an owner lets it run.
CREATE FUNCTION campus.fleet_approval() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF (TG_OP='INSERT' AND NEW.asked_by IS DISTINCT FROM campus.user_ctx())
  OR (TG_OP='UPDATE' AND NEW.approved_by IS DISTINCT FROM OLD.approved_by
   AND (campus.platform_role() IS DISTINCT FROM 'Owner' OR NEW.approved_by IS DISTINCT FROM campus.user_ctx()))
  OR (TG_OP='UPDATE' AND OLD.status='Waiting' AND NEW.status NOT IN ('Waiting','Cancelled') AND NEW.approved_by IS NULL) THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fleet_approval BEFORE INSERT OR UPDATE ON campus.fleet_rollouts
 FOR EACH ROW EXECUTE FUNCTION campus.fleet_approval();
CREATE FUNCTION campus.fleet_job_added() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF EXISTS(SELECT FROM campus.fleet_rollouts r JOIN campus.fleet_servers s ON s.id=NEW.server_id
   WHERE r.id=NEW.rollout_id AND r.kind='Update' AND s.environment='Live' AND r.status<>'Waiting') THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 RETURN NEW;
END $$;
CREATE TRIGGER fleet_job_added BEFORE INSERT ON campus.fleet_jobs
 FOR EACH ROW EXECUTE FUNCTION campus.fleet_job_added();

-- The server whose agent is asking. The API sets this only after it has checked the signature. A login
-- never holds a colon, so no person can be taken for an agent.
CREATE FUNCTION campus.fleet_agent() RETURNS uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id FROM campus.fleet_servers s
 WHERE campus.school_ctx()='platform' AND campus.user_ctx()='agent:'||s.id AND s.public_key IS NOT NULL AND NOT s.retired
$$;
CREATE FUNCTION campus.fleet_key(target uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS
$$ SELECT public_key FROM campus.fleet_servers WHERE id=target AND NOT retired $$;
CREATE FUNCTION campus.fleet_join(hashed text, key text) RETURNS TABLE(id uuid, name text)
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.fleet_servers s SET public_key=key,code_hash=NULL,code_until=NULL,stamp=0
 WHERE s.code_hash=hashed AND s.code_until > now() AND NOT s.retired RETURNING s.id,s.name
$$;
-- True once for each request.
CREATE FUNCTION campus.fleet_stamp(wanted bigint) RETURNS boolean
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 UPDATE campus.fleet_servers SET stamp=wanted WHERE id=campus.fleet_agent() AND stamp < wanted;
 RETURN FOUND;
END $$;

-- Brings every open update up to date with what happened: stops one that went wrong and ends one that is through.
CREATE FUNCTION campus.fleet_settle() RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.platform_role() IS NULL AND campus.fleet_agent() IS NULL THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 PERFORM pg_advisory_xact_lock(hashtext('campus.fleet'));
 UPDATE campus.fleet_jobs SET status='Failed',lease=NULL,finished=now(),
  error='The server stopped reporting during the update. Check it before you try again.'
  WHERE status='Running' AND lease < now();
 UPDATE campus.fleet_rollouts r SET status='Paused',version=r.version+1,
  reason=(SELECT s.name||CASE count(*) OVER () WHEN 1 THEN '' ELSE ' and others' END||' did not finish.'
   FROM campus.fleet_jobs j JOIN campus.fleet_servers s ON s.id=j.server_id
   WHERE j.rollout_id=r.id AND j.status='Failed' ORDER BY j.finished LIMIT 1)
  WHERE r.status='Running' AND EXISTS(SELECT FROM campus.fleet_jobs j WHERE j.rollout_id=r.id AND j.status='Failed');
 -- A server that took the release and then went wrong or silent stops the groups after it.
 UPDATE campus.fleet_rollouts r SET status='Paused',version=r.version+1,reason=x.reason
  FROM (SELECT DISTINCT ON (j.rollout_id) j.rollout_id,
    s.name||CASE WHEN s.healthy THEN ' stopped reporting' ELSE ' is not well' END||' after the update.' AS reason
   FROM campus.fleet_jobs j JOIN campus.fleet_servers s ON s.id=j.server_id
   WHERE j.status='Done' AND NOT s.retired AND (NOT s.healthy OR s.seen < now()-interval '5 minutes')
   ORDER BY j.rollout_id,j.finished) x
  WHERE x.rollout_id=r.id AND r.status='Running';
 UPDATE campus.fleet_rollouts r SET status='Done',version=r.version+1,reason=CASE r.kind WHEN 'Update' THEN '' ELSE r.reason END
  WHERE r.status='Running'
   AND NOT EXISTS(SELECT FROM campus.fleet_jobs j WHERE j.rollout_id=r.id AND j.status IN ('Queued','Running','Failed'))
   AND NOT EXISTS(SELECT FROM campus.fleet_jobs j WHERE j.rollout_id=r.id AND j.finished > now()-make_interval(mins=>r.observe));
END $$;

CREATE FUNCTION campus.fleet_heard(report jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.fleet_servers SET seen=now(),agent=report->>'agent',release=report->>'release',
  previous=report->>'previous',slot=report->>'slot',migration=(report->>'migration')::int,
  oldest=(report->>'oldest')::int,healthy=(report->>'healthy')::boolean,checks=report->'checks',
  disk_free=(report->>'diskFree')::int,memory_free=(report->>'memoryFree')::int,
  backup_at=(report->>'backupAt')::timestamptz
 WHERE id=campus.fleet_agent()
$$;

-- Whether an update may start on this server now. A rollback never waits for a better hour.
CREATE FUNCTION campus.fleet_open_now(target uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT coalesce(hold_until < (now() AT TIME ZONE 'Asia/Kolkata')::date,true)
  AND (window_from IS NULL
   OR (extract(hour FROM now() AT TIME ZONE 'Asia/Kolkata')::int-window_from+24)%24 < window_hours)
 FROM campus.fleet_servers WHERE id=target
$$;

-- An agent says how its server is and receives its work, if there is any. The same work comes again until
-- the agent reports how it ended, so nothing is lost when either side restarts.
CREATE FUNCTION campus.fleet_poll(report jsonb)
RETURNS TABLE(id uuid, kind text, release text, manifest text, signature text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 me uuid := campus.fleet_agent();
 found uuid;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 -- The lock comes first everywhere, so that two agents never wait for each other.
 PERFORM pg_advisory_xact_lock(hashtext('campus.fleet'));
 PERFORM campus.fleet_heard(report);
 PERFORM campus.fleet_settle();
 SELECT j.id INTO found FROM campus.fleet_jobs j WHERE j.server_id=me AND j.status='Running';
 IF found IS NULL THEN
  SELECT j.id INTO found FROM campus.fleet_jobs j
   JOIN campus.fleet_rollouts r ON r.id=j.rollout_id JOIN campus.fleet_releases v ON v.version=r.release
   WHERE j.server_id=me AND j.status='Queued' AND r.status='Running'
    AND (r.kind='Rollback' OR (v.withdrawn IS NULL AND campus.fleet_open_now(me)))
    AND NOT EXISTS(SELECT FROM campus.fleet_jobs e WHERE e.rollout_id=j.rollout_id AND e.wave<j.wave
     AND (e.status IN ('Queued','Running','Failed') OR e.finished > now()-make_interval(mins=>r.observe)))
   ORDER BY r.asked_at LIMIT 1;
  UPDATE campus.fleet_jobs j SET status='Running',started=now(),finished=NULL,error='',steps='[]',
   lease=now()+interval '30 minutes' WHERE j.id=found;
 END IF;
 RETURN QUERY SELECT j.id,r.kind,r.release,v.manifest,v.signature FROM campus.fleet_jobs j
  JOIN campus.fleet_rollouts r ON r.id=j.rollout_id JOIN campus.fleet_releases v ON v.version=r.release
  WHERE j.id=found;
END $$;

-- Progress of the work in hand. Done counts only when the server also says that it runs the release.
CREATE FUNCTION campus.fleet_progress(job uuid, outcome text, said jsonb, problem text, report jsonb) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE
 me uuid := campus.fleet_agent();
 wanted text;
BEGIN
 IF me IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 PERFORM pg_advisory_xact_lock(hashtext('campus.fleet'));
 PERFORM campus.fleet_heard(report);
 SELECT r.release INTO wanted FROM campus.fleet_jobs j JOIN campus.fleet_rollouts r ON r.id=j.rollout_id
  WHERE j.id=job AND j.server_id=me;
 IF wanted IS NULL THEN RETURN NULL; END IF;
 IF outcome='Done' AND report->>'release' IS DISTINCT FROM wanted THEN
  outcome := 'Failed';
  problem := 'The server says that it runs another release.';
 END IF;
 UPDATE campus.fleet_jobs j SET status=outcome,steps=said,
  error=CASE outcome WHEN 'Failed' THEN problem ELSE '' END,
  finished=CASE outcome WHEN 'Running' THEN NULL ELSE now() END,
  lease=CASE outcome WHEN 'Running' THEN now()+interval '30 minutes' END
  WHERE j.id=job AND j.status='Running';
 PERFORM campus.fleet_settle();
 RETURN (SELECT j.status FROM campus.fleet_jobs j WHERE j.id=job);
END $$;

DO $$
DECLARE f text;
BEGIN
 FOREACH f IN ARRAY ARRAY['fleet_approval()','fleet_job_added()','fleet_heard(jsonb)','fleet_open_now(uuid)',
  'fleet_agent()','fleet_key(uuid)','fleet_join(text,text)','fleet_stamp(bigint)','fleet_settle()',
  'fleet_poll(jsonb)','fleet_progress(uuid,text,jsonb,text,jsonb)'] LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION campus.'||f||' FROM PUBLIC';
  IF f !~ '^fleet_(approval|job_added|heard|open_now)' THEN
   EXECUTE 'GRANT EXECUTE ON FUNCTION campus.'||f||' TO campus_api';
  END IF;
 END LOOP;
END $$;
