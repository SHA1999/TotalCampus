-- A server for one school, set up from the owner portal: the apps it runs, the one connection that installs the
-- agent, its first release and its school. A person's password or key for the server is never stored.

ALTER TABLE campus.fleet_servers
 ADD COLUMN apps text[] NOT NULL DEFAULT '{ERP,CRM,HRMS,LMS,Portal}'
  CHECK (apps <@ ARRAY['ERP','CRM','HRMS','LMS','Portal','Platform'] AND 'ERP'=ANY(apps)),
 -- What the agent last said that it runs.
 ADD COLUMN running text[];
GRANT SELECT(apps,running), INSERT(apps), UPDATE(apps) ON campus.fleet_servers TO campus_api;

CREATE TABLE campus.fleet_setups (
  server_id uuid PRIMARY KEY REFERENCES campus.fleet_servers,
  school_id text REFERENCES campus.schools CHECK (school_id <> 'platform'),
  admin text NOT NULL DEFAULT '' CHECK (length(admin) <= 120),
  -- The code of the school. It opens the new server once the school is there.
  code text,
  rollout_id uuid NOT NULL UNIQUE REFERENCES campus.fleet_rollouts,
  private_certificate boolean NOT NULL DEFAULT false,
  status text NOT NULL CHECK (status IN ('Manual','Connecting','Connected','Failed')),
  host text NOT NULL DEFAULT '' CHECK (length(host) <= 253),
  -- The key that the server showed when it was first reached. Another one is refused.
  fingerprint text NOT NULL DEFAULT '' CHECK (length(fingerprint) <= 100),
  steps jsonb NOT NULL DEFAULT '[]',
  error text NOT NULL DEFAULT '' CHECK (length(error) <= 300),
  touched timestamptz NOT NULL DEFAULT now(),
  -- The first administrator's password, encrypted by the API. It goes ten minutes after somebody saw it.
  account text,
  account_until timestamptz
);
ALTER TABLE campus.fleet_setups ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.fleet_setups FORCE ROW LEVEL SECURITY;
CREATE POLICY team_reads ON campus.fleet_setups FOR SELECT TO campus_api
 USING ((SELECT campus.platform_role()) IS NOT NULL);
CREATE POLICY owner_adds ON campus.fleet_setups FOR INSERT TO campus_api
 WITH CHECK ((SELECT campus.platform_role())='Owner');
CREATE POLICY owner_changes ON campus.fleet_setups FOR UPDATE TO campus_api
 USING ((SELECT campus.platform_role())='Owner') WITH CHECK ((SELECT campus.platform_role())='Owner');
GRANT SELECT(server_id,school_id,admin,code,rollout_id,private_certificate,status,host,fingerprint,steps,error,touched),
 INSERT(server_id,school_id,admin,code,rollout_id,private_certificate,status,host),
 UPDATE(status,host,fingerprint,steps,error,touched) ON campus.fleet_setups TO campus_api;

CREATE OR REPLACE FUNCTION campus.fleet_heard(report jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.fleet_servers SET seen=now(),agent=report->>'agent',release=report->>'release',
  previous=report->>'previous',slot=report->>'slot',migration=(report->>'migration')::int,
  oldest=(report->>'oldest')::int,healthy=(report->>'healthy')::boolean,checks=report->'checks',
  disk_free=(report->>'diskFree')::int,memory_free=(report->>'memoryFree')::int,
  backup_at=(report->>'backupAt')::timestamptz,
  running=(SELECT array_agg(x) FROM jsonb_array_elements_text(
   CASE jsonb_typeof(report->'apps') WHEN 'array' THEN report->'apps' ELSE '[]' END) x)
 WHERE id=campus.fleet_agent()
$$;

-- What the agent that is asking should run, and the school to add when this is the first job of its server.
CREATE FUNCTION campus.fleet_duty(job uuid)
RETURNS TABLE(apps text[], school text, name text, code text, admin text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.fleet_agent() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 UPDATE campus.fleet_setups u SET account=NULL WHERE u.account IS NOT NULL AND u.account_until < now();
 RETURN QUERY SELECT s.apps,c.id,c.name,u.code,u.admin FROM campus.fleet_servers s
  LEFT JOIN campus.fleet_jobs j ON j.id=job AND j.server_id=s.id
  LEFT JOIN campus.fleet_setups u ON u.server_id=s.id AND u.rollout_id=j.rollout_id
  LEFT JOIN campus.schools c ON c.id=u.school_id
  WHERE s.id=campus.fleet_agent();
END $$;

-- The school is open on its own server. Keeps the first password, and sends the school's code there, so that
-- the phone app finds it.
CREATE FUNCTION campus.fleet_opened(job uuid, sealed text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE made record;
BEGIN
 IF campus.fleet_agent() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 SELECT u.school_id,u.code,s.id AS server,s.address,c.name INTO made
  FROM campus.fleet_jobs j JOIN campus.fleet_setups u ON u.rollout_id=j.rollout_id AND u.server_id=j.server_id
  JOIN campus.fleet_servers s ON s.id=j.server_id JOIN campus.schools c ON c.id=u.school_id
  WHERE j.id=job AND j.server_id=campus.fleet_agent() AND j.status='Done';
 IF NOT FOUND THEN RETURN; END IF;
 UPDATE campus.fleet_setups SET account=sealed,account_until=NULL WHERE server_id=made.server AND sealed IS NOT NULL;
 UPDATE campus.school_directory SET school_id=NULL,name=made.name,server=made.address
  WHERE school_id=made.school_id OR (code=made.code AND school_id IS NULL);
END $$;

CREATE FUNCTION campus.fleet_accounts() RETURNS SETOF uuid
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT server_id FROM campus.fleet_setups WHERE account IS NOT NULL AND campus.platform_role()='Owner'
  AND (account_until IS NULL OR account_until > now())
$$;
CREATE FUNCTION campus.fleet_account(target uuid) RETURNS text
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE kept text;
BEGIN
 IF campus.platform_role() IS DISTINCT FROM 'Owner' THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 UPDATE campus.fleet_setups SET account_until=coalesce(account_until,now()+interval '10 minutes')
  WHERE server_id=target AND account IS NOT NULL AND (account_until IS NULL OR account_until > now())
  RETURNING account INTO kept;
 RETURN kept;
END $$;

DO $$
DECLARE f text;
BEGIN
 FOREACH f IN ARRAY ARRAY['fleet_duty(uuid)','fleet_opened(uuid,text)','fleet_accounts()','fleet_account(uuid)'] LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION campus.'||f||' FROM PUBLIC';
  EXECUTE 'GRANT EXECUTE ON FUNCTION campus.'||f||' TO campus_api';
 END LOOP;
END $$;
