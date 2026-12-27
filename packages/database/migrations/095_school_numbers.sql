-- Numbers about each school for the people who run the server. See docs/monitoring.md. Only totals and
-- times leave a school, as in the owner portal. The worker asks once every half minute.
CREATE FUNCTION campus.school_numbers()
RETURNS TABLE(school text, staff_active integer, families_active integer, last_used double precision,
 messages_waiting integer, oldest_waiting double precision, messages_failed integer,
 steps_waiting integer, cases_stuck integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT s.id, coalesce(p.staff,0)::int, coalesce(p.families,0)::int, extract(epoch FROM p.seen)::float8,
  coalesce(w.n,0)::int, coalesce(greatest(extract(epoch FROM now()-w.since),0),0)::float8,
  coalesce(f.n,0)::int, coalesce(j.n,0)::int, coalesce(i.n,0)::int
 FROM campus.schools s
 LEFT JOIN LATERAL (
  SELECT (SELECT max(x.seen) FROM campus.sessions x WHERE x.school_id=s.id) AS seen,
   count(*) FILTER (WHERE NOT t.family) AS staff, count(*) FILTER (WHERE t.family) AS families
  FROM (SELECT EXISTS(SELECT FROM campus.portal_logins l WHERE l.school_id=s.id AND l.login=a.login) AS family
   FROM (SELECT DISTINCT x.login FROM campus.sessions x
    WHERE x.school_id=s.id AND x.seen>now()-interval '15 minutes') a) t) p ON true
 LEFT JOIN LATERAL (
  SELECT count(*) AS n, min(q.since) AS since FROM (
   SELECT m.created AS since FROM campus.interactions m WHERE m.school_id=s.id AND m.status='Queued'
   -- Reminders and review requests wait for the sending hours of the school, so they are not late.
   UNION ALL SELECT m.send_after FROM campus.lead_messages m WHERE m.school_id=s.id AND m.status='Queued'
    AND m.send_after<=now() AND m.purpose NOT IN ('Reminder','Review request')
   UNION ALL SELECT m.send_after FROM campus.email_thanks m
    WHERE m.school_id=s.id AND m.status='Queued' AND m.send_after<=now()
   UNION ALL SELECT m.created FROM campus.notifications m
    WHERE m.school_id=s.id AND m.status='Queued' AND m.channel<>'Phone'
   UNION ALL SELECT m.created FROM campus.notifications m
    WHERE m.school_id=s.id AND m.status IN ('Queued','Sending') AND m.channel='Phone'
   UNION ALL SELECT greatest(m.created,m.due::timestamptz) FROM campus.notification_events m
    WHERE m.school_id=s.id AND m.processed IS NULL AND m.due<=current_date) q) w ON true
 LEFT JOIN LATERAL (
  SELECT count(*) AS n FROM (
   SELECT FROM campus.interactions m WHERE m.school_id=s.id AND m.created>now()-interval '1 day'
    AND m.direction='Outbound' AND m.status IN ('Failed','Review')
   UNION ALL SELECT FROM campus.lead_messages m WHERE m.school_id=s.id AND m.updated>now()-interval '1 day'
    AND m.status IN ('Failed','Review')
   UNION ALL SELECT FROM campus.email_thanks m WHERE m.school_id=s.id AND m.updated>now()-interval '1 day'
    AND m.status IN ('Failed','Review')
   UNION ALL SELECT FROM campus.notifications m WHERE m.school_id=s.id AND m.updated>now()-interval '1 day'
    AND m.status IN ('Failed','Review')) q) f ON true
 LEFT JOIN LATERAL (SELECT count(*) AS n FROM campus.workflow_jobs k
  WHERE k.school_id=s.id AND k.status='Queued' AND k.run_at<=now()) j ON true
 LEFT JOIN LATERAL (SELECT count(*) AS n FROM campus.workflow_instances k
  WHERE k.school_id=s.id AND k.status='Failed') i ON true
 WHERE s.id<>'platform'
$$;
REVOKE ALL ON FUNCTION campus.school_numbers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.school_numbers() TO campus_worker;

-- Ended sessions are kept, so the newest are found by time.
CREATE INDEX sessions_seen ON campus.sessions(school_id,seen);
CREATE INDEX notifications_failed ON campus.notifications(school_id,updated) WHERE status IN ('Failed','Review');
CREATE INDEX lead_messages_failed ON campus.lead_messages(school_id,updated) WHERE status IN ('Failed','Review');
CREATE INDEX workflows_failed ON campus.workflow_instances(school_id) WHERE status='Failed';
