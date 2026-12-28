-- What the second load test on a real server found. See docs/load-tests.md.
-- When buses come near, handling their alerts slowed every screen for the first seconds.

-- What waits for the worker, by school. It asks once in a round for all schools. Visiting every school each
-- second to find nothing took about a tenth of a small server.
CREATE FUNCTION campus.schools_with_work() RETURNS TABLE(school text,messages boolean,phone boolean,trips boolean,roads boolean)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan AS $$
DECLARE today date := campus.school_day();
BEGIN
 RETURN QUERY SELECT * FROM (SELECT s.id,
   w.events
   OR EXISTS(SELECT FROM campus.notifications n WHERE n.school_id=s.id AND n.status='Queued' AND n.channel<>'Phone')
   OR EXISTS(SELECT FROM campus.interactions i WHERE i.school_id=s.id AND i.status='Queued')
   OR EXISTS(SELECT FROM campus.events e WHERE e.school_id=s.id AND e.processed IS NULL)
   OR EXISTS(SELECT FROM campus.object_deletions o WHERE o.school_id=s.id AND o.retry_at<=now()) AS messages,
   w.events OR EXISTS(SELECT FROM campus.notifications n WHERE n.school_id=s.id AND n.channel='Phone'
    AND n.status IN ('Queued','Sending')) AS phone,
   EXISTS(SELECT FROM campus.bus_trips t WHERE t.school_id=s.id AND NOT t.learned
    AND (t.ended IS NOT NULL OR t.started<=now()-interval '4 hours')) AS trips,
   EXISTS(SELECT FROM campus.bus_roads r WHERE r.school_id=s.id AND r.legs IS NULL AND r.due<=now()) AS roads
  FROM campus.schools s
  CROSS JOIN LATERAL (SELECT EXISTS(SELECT FROM campus.notification_events e
   WHERE e.school_id=s.id AND e.processed IS NULL AND e.due<=today) AS events) w) x
  WHERE x.messages OR x.phone OR x.trips OR x.roads ORDER BY x.id;
END $$;
REVOKE ALL ON FUNCTION campus.schools_with_work() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.schools_with_work() TO campus_worker;

-- The same families as before. The database keeps the plan instead of making it again for each bus.
CREATE OR REPLACE FUNCTION campus.bus_audience(e campus.notification_events)
RETURNS TABLE(student_id uuid,guardian_id uuid,facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan AS $$
#variable_conflict use_column
DECLARE today date := campus.school_day(); here text := e.school_id; ride uuid := (e.facts->>'trip')::uuid;
 place text := e.facts->>'stop'; everyone boolean := e.event='Bus arrived'; words jsonb := e.facts;
BEGIN
 -- Late news about a bus is wrong news.
 IF e.created<=now()-interval '5 minutes' THEN RETURN; END IF;
 RETURN QUERY SELECT (array_agg(s.id ORDER BY s.name,s.id))[1],l.guardian_id,words||jsonb_build_object('student',
  regexp_replace(string_agg(s.name,', ' ORDER BY s.name,s.id),', ([^,]*)$',' and \1'))
 FROM campus.bus_trips t
 JOIN campus.service_members v ON (v.school_id,v.group_id)=(t.school_id,t.route_id) AND v.ends IS NULL
  AND v.starts<=today AND (everyone OR v.stop=place)
 JOIN campus.students s ON (s.school_id,s.id)=(v.school_id,v.student_id)
 JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(s.school_id,s.id) AND l.status='Verified'
 WHERE t.school_id=here AND t.id=ride AND (everyone OR t.ended IS NULL)
  AND NOT EXISTS(SELECT FROM campus.annual_enrolments a JOIN campus.student_leave x ON (x.school_id,x.enrolment_id)=(a.school_id,a.id)
    WHERE a.school_id=s.school_id AND a.student_id=s.id AND x.status='Approved' AND today BETWEEN x.from_day AND x.to_day)
 GROUP BY l.guardian_id;
END $$;

-- As before, but the school's alert settings are read once for each kind of alert, not for each event.
CREATE OR REPLACE FUNCTION campus.fan_out_notifications() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog SET plan_cache_mode=force_generic_plan AS $$
DECLARE e campus.notification_events; total integer := 0; added integer; school text; here text := campus.school_ctx();
 today date := campus.school_day(); kind text; ways text[]; subjects text[]; bodies text[];
BEGIN
 FOR e IN SELECT * FROM campus.notification_events WHERE school_id=here AND processed IS NULL
   AND due<=today ORDER BY event LIKE 'Bus %' DESC,created LIMIT 100 FOR UPDATE SKIP LOCKED LOOP
  IF school IS NULL THEN SELECT name INTO school FROM campus.schools WHERE id=here; END IF;
  IF kind IS DISTINCT FROM e.event THEN
   kind := e.event;
   SELECT array_agg(s.channel),array_agg(s.subject),array_agg(s.body) INTO ways,subjects,bodies
    FROM campus.notification_settings() s WHERE s.event=kind AND s.enabled;
  END IF;
  added := 0;
  IF ways IS NOT NULL THEN
   INSERT INTO campus.notifications(school_id,event_id,event,student_id,guardian_id,login,channel,destination,subject,body,facts,status)
   SELECT e.school_id,e.id,e.event,a.student_id,a.guardian_id,
    CASE WHEN s.channel IN ('In-app','Phone') THEN p.login END, s.channel,
    CASE s.channel WHEN 'Email' THEN g.email WHEN 'In-app' THEN '' WHEN 'Phone' THEN '' ELSE g.phone END,
    left(campus.render_text(s.subject,f.facts),200),left(campus.render_text(s.body,f.facts),2000),a.facts,
    CASE WHEN o.guardian_id IS NOT NULL THEN 'Opted out' WHEN s.channel='In-app' THEN 'Delivered' ELSE 'Queued' END
   FROM campus.notification_audience(e) a
   JOIN campus.guardians g ON (g.school_id,g.id)=(e.school_id,a.guardian_id)
   CROSS JOIN unnest(ways,subjects,bodies) s(channel,subject,body)
   CROSS JOIN LATERAL (SELECT CASE WHEN s.channel='Phone' THEN a.facts||jsonb_build_object('school',school,
     'first',split_part(a.facts->>'student',' ',1)) ELSE a.facts END AS facts) f
   LEFT JOIN LATERAL (SELECT pl.login FROM campus.portal_logins pl
     JOIN campus.memberships m ON (m.school_id,m.user_id)=(pl.school_id,pl.login)
     WHERE pl.school_id=e.school_id AND pl.guardian_id=a.guardian_id AND m.active AND 'Parent'=ANY(m.profiles)) p ON true
   LEFT JOIN campus.notification_optouts o ON (o.school_id,o.guardian_id,o.event,o.channel)=(e.school_id,a.guardian_id,e.event,s.channel)
   WHERE CASE s.channel WHEN 'In-app' THEN p.login IS NOT NULL WHEN 'Email' THEN g.email<>''
     WHEN 'Phone' THEN EXISTS(SELECT FROM campus.phones h WHERE (h.school_id,h.login)=(e.school_id,p.login))
      -- The words are the same for each bill, so several bills need one alert.
      AND NOT EXISTS(SELECT FROM campus.notifications n WHERE n.school_id=e.school_id AND n.guardian_id=a.guardian_id
       AND n.channel='Phone' AND n.event=e.event AND n.created>now()-CASE e.event WHEN 'Fee due' THEN interval '20 hours'
        WHEN 'Payment receipt' THEN interval '10 minutes' END)
     ELSE g.phone<>'' END
   ON CONFLICT DO NOTHING;
   GET DIAGNOSTICS added = ROW_COUNT;
  END IF;
  UPDATE campus.notification_events SET processed=now(),recipients=added WHERE school_id=e.school_id AND id=e.id;
  total := total+added;
 END LOOP;
 RETURN total;
END $$;
