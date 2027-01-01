-- A server keeps its last five releases, and any of them that works on its database can be opened again.
-- See docs/releases.md.
ALTER TABLE campus.fleet_servers ADD COLUMN kept text[] NOT NULL DEFAULT '{}' CHECK (cardinality(kept) <= 5);
GRANT SELECT(kept) ON campus.fleet_servers TO campus_api;

-- As in migration 113, with the kept releases.
CREATE OR REPLACE FUNCTION campus.fleet_heard(report jsonb) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.fleet_servers SET seen=now(),agent=report->>'agent',release=report->>'release',
  previous=report->>'previous',
  kept=ARRAY(SELECT x FROM jsonb_array_elements_text(coalesce(report->'kept','[]')) WITH ORDINALITY AS k(x,n) ORDER BY n),
  slot=report->>'slot',migration=(report->>'migration')::int,
  oldest=(report->>'oldest')::int,healthy=(report->>'healthy')::boolean,checks=report->'checks',
  disk_free=(report->>'diskFree')::int,memory_free=(report->>'memoryFree')::int,
  backup_at=(report->>'backupAt')::timestamptz,copies=report->'copies',
  running=(SELECT array_agg(x) FROM jsonb_array_elements_text(
   CASE jsonb_typeof(report->'apps') WHEN 'array' THEN report->'apps' ELSE '[]' END) x)
 WHERE id=campus.fleet_agent()
$$;
