-- The uploaded files of a new school server go to a bucket of its own in Cloudflare R2. The portal makes the
-- bucket and a key for it, and hands both to the server with its first job.

ALTER TABLE campus.fleet_servers
 ADD COLUMN files_bucket text CHECK (length(files_bucket) <= 64),
 -- The name of the key at Cloudflare, not its secret.
 ADD COLUMN files_key text CHECK (length(files_key) <= 64);
GRANT SELECT(files_bucket,files_key), INSERT(files_bucket,files_key) ON campus.fleet_servers TO campus_api;

-- The address, bucket and key, encrypted by the API. Gone once the server has them.
ALTER TABLE campus.fleet_setups ADD COLUMN files text;
GRANT INSERT(files) ON campus.fleet_setups TO campus_api;

DROP FUNCTION campus.fleet_duty(uuid);
CREATE FUNCTION campus.fleet_duty(job uuid)
RETURNS TABLE(apps text[], school text, name text, code text, admin text, files text)
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.fleet_agent() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 UPDATE campus.fleet_setups u SET account=NULL WHERE u.account IS NOT NULL AND u.account_until < now();
 RETURN QUERY SELECT s.apps,c.id,c.name,u.code,u.admin,u.files FROM campus.fleet_servers s
  LEFT JOIN campus.fleet_jobs j ON j.id=job AND j.server_id=s.id
  LEFT JOIN campus.fleet_setups u ON u.server_id=s.id AND u.rollout_id=j.rollout_id
  LEFT JOIN campus.schools c ON c.id=u.school_id
  WHERE s.id=campus.fleet_agent();
END $$;
REVOKE ALL ON FUNCTION campus.fleet_duty(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.fleet_duty(uuid) TO campus_api;

-- As in migration 111, and the server keeps its own copy of the key from now on.
CREATE OR REPLACE FUNCTION campus.fleet_opened(job uuid, sealed text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE made record;
BEGIN
 IF campus.fleet_agent() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 UPDATE campus.fleet_setups u SET files=NULL FROM campus.fleet_jobs j
  WHERE j.id=job AND j.server_id=campus.fleet_agent() AND j.status='Done'
   AND u.rollout_id=j.rollout_id AND u.server_id=j.server_id;
 SELECT u.school_id,u.code,s.id AS server,s.address,c.name INTO made
  FROM campus.fleet_jobs j JOIN campus.fleet_setups u ON u.rollout_id=j.rollout_id AND u.server_id=j.server_id
  JOIN campus.fleet_servers s ON s.id=j.server_id JOIN campus.schools c ON c.id=u.school_id
  WHERE j.id=job AND j.server_id=campus.fleet_agent() AND j.status='Done';
 IF NOT FOUND THEN RETURN; END IF;
 UPDATE campus.fleet_setups SET account=sealed,account_until=NULL WHERE server_id=made.server AND sealed IS NOT NULL;
 UPDATE campus.school_directory SET school_id=NULL,name=made.name,server=made.address
  WHERE school_id=made.school_id OR (code=made.code AND school_id IS NULL);
END $$;
