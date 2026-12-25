-- Each branch has its own place on the map. A bus route and a notice can be for one branch.
-- The main branch keeps the place that the school had.
ALTER TABLE campus.school_places ADD COLUMN branch_id uuid;
UPDATE campus.school_places p SET branch_id=b.id FROM campus.branches b WHERE b.school_id=p.school_id AND b.main;
ALTER TABLE campus.school_places ALTER COLUMN branch_id SET NOT NULL,
 DROP CONSTRAINT school_places_pkey,
 ADD PRIMARY KEY(school_id,branch_id),
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
GRANT INSERT(branch_id) ON campus.school_places TO campus_api;

-- Empty means every branch. The bus of such a route goes to the main branch.
ALTER TABLE campus.service_groups ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
ALTER TABLE campus.notices ADD COLUMN branch_id uuid,
 ADD FOREIGN KEY(school_id,branch_id) REFERENCES campus.branches;
GRANT INSERT(branch_id),UPDATE(branch_id) ON campus.service_groups,campus.notices TO campus_api;

-- Where a branch is. A branch that nobody put on the map has no place, rather than that of another one.
CREATE FUNCTION campus.school_at(school text, branch uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object('lat',p.lat,'lng',p.lng) FROM campus.school_places p
 WHERE p.school_id=school AND p.branch_id=coalesce(branch,(SELECT b.id FROM campus.branches b WHERE b.school_id=school AND b.main))
$$;
REVOKE ALL ON FUNCTION campus.school_at(text,uuid) FROM PUBLIC;

-- As before, with the place of the route's own branch.
CREATE OR REPLACE FUNCTION campus.want_roads(school text, route uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE way text; places jsonb; base jsonb;
BEGIN
 SELECT campus.school_at(g.school_id,g.branch_id) INTO base FROM campus.service_groups g WHERE g.school_id=school AND g.id=route;
 FOREACH way IN ARRAY ARRAY['Pickup','Drop'] LOOP
  SELECT jsonb_agg(s.stop->'place' ORDER BY s.stop->>CASE way WHEN 'Pickup' THEN 'pickup' ELSE 'drop' END COLLATE "C",s.n)
   INTO places FROM campus.service_groups g, jsonb_array_elements(g.stops) WITH ORDINALITY s(stop,n)
   WHERE g.school_id=school AND g.id=route AND g.kind='Transport' AND g.active AND jsonb_typeof(s.stop->'place')='object';
  IF base IS NOT NULL AND places IS NOT NULL THEN
   places := CASE way WHEN 'Pickup' THEN places||jsonb_build_array(base) ELSE jsonb_build_array(base)||places END;
  END IF;
  IF coalesce(jsonb_array_length(places),0)<2 THEN
   DELETE FROM campus.bus_roads r WHERE r.school_id=school AND r.route_id=route AND r.direction=way;
  ELSE
   INSERT INTO campus.bus_roads AS r (school_id,route_id,direction,points) VALUES(school,route,way,places)
   ON CONFLICT (school_id,route_id,direction) DO UPDATE SET points=excluded.points,legs=NULL,tries=0,due=now()
    WHERE r.points IS DISTINCT FROM excluded.points;
  END IF;
 END LOOP;
END $$;
DROP TRIGGER route_roads ON campus.service_groups;
CREATE TRIGGER route_roads AFTER INSERT OR UPDATE OF stops,active,branch_id ON campus.service_groups
 FOR EACH ROW WHEN (NEW.kind='Transport') EXECUTE FUNCTION campus.route_roads();
CREATE OR REPLACE FUNCTION campus.bus_state(route uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
  'today',campus.school_day(),'time',to_char(now() AT TIME ZONE 'Asia/Kolkata','HH24:MI'),
  'route',jsonb_build_object('id',g.id,'name',g.name,'place',g.place,'contact',g.contact,'phone',g.phone),
  'stops',g.stops,
  'school',campus.school_at(g.school_id,g.branch_id),
  'days',(SELECT to_jsonb(w.days) FROM campus.school_weeks w WHERE w.school_id=g.school_id),
  'holidays',(SELECT coalesce(jsonb_agg(h.day ORDER BY h.day),'[]') FROM campus.holidays h
    WHERE h.school_id=g.school_id AND h.day BETWEEN campus.school_day() AND campus.school_day()+60),
  'done',(SELECT coalesce(jsonb_agg(DISTINCT t.direction),'[]') FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NOT NULL
     AND (t.started AT TIME ZONE 'Asia/Kolkata')::date=campus.school_day()),
  'road',(SELECT jsonb_build_object('points',r.points,'legs',r.legs) FROM campus.bus_roads r JOIN campus.bus_trips t
     ON (t.school_id,t.route_id,t.direction)=(r.school_id,r.route_id,r.direction)
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND r.legs IS NOT NULL),
  'track',(SELECT jsonb_agg(jsonb_build_array(p.lat,p.lng,extract(epoch FROM p.seen)::bigint) ORDER BY p.seen)
    FROM campus.bus_tracks p JOIN campus.bus_trips t ON (t.school_id,t.id)=(p.school_id,p.trip_id)
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'),
  'trip',(SELECT jsonb_build_object('id',t.id,'direction',t.direction,'started',t.started,'stops',t.stops,'passed',t.passed,
     'lat',t.lat,'lng',t.lng,'heading',t.heading,'age',extract(epoch FROM now()-t.located)::int) FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'))
 FROM campus.service_groups g
 WHERE g.school_id=campus.school_ctx() AND g.id=route AND g.kind='Transport' AND g.active
$$;

-- As before, with only the notices for the branches of the children.
CREATE OR REPLACE FUNCTION campus.family_notices() RETURNS TABLE(id uuid, title text, body text, audience text, grade integer,
 starts text, ends text, active boolean, version integer, kind text, pinned boolean, "eventOn" text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n.id,n.title,n.body,n.audience,n.grade,n.starts::text,n.ends::text,n.active,n.version,
  n.kind,n.pinned,n.event_on::text FROM campus.notices n
 WHERE n.school_id=campus.school_ctx() AND n.active AND n.audience IN ('Everyone','Families')
  AND campus.school_day() BETWEEN n.starts AND coalesce(n.ends,'infinity')
  AND EXISTS(SELECT FROM campus.family_children() c
    JOIN campus.annual_enrolments a ON a.school_id=n.school_id AND a.id=c."enrolmentId"
    WHERE (n.grade IS NULL OR (c.active AND c.grade=n.grade)) AND (n.branch_id IS NULL OR (c.active AND a.branch_id=n.branch_id)))
 ORDER BY n.pinned DESC,n.starts DESC,n.created DESC,n.id LIMIT 50
$$;
CREATE OR REPLACE FUNCTION campus.notification_audience(e campus.notification_events)
RETURNS TABLE(student_id uuid, guardian_id uuid, facts jsonb)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE n campus.notices;
BEGIN
 IF e.event='Absence' THEN
  -- A teacher may correct the register before the alert goes out.
  IF NOT EXISTS(SELECT FROM campus.attendance_marks m WHERE m.school_id=e.school_id
     AND m.enrolment_id=(e.facts->>'enrolment')::uuid AND m.day=(e.facts->>'day')::date AND m.status='Absent') THEN
   RETURN;
  END IF;
 ELSIF e.event='Result published' THEN
  RETURN QUERY SELECT a.student_id,l.guardian_id,e.facts||jsonb_build_object('student',s.name)
   FROM campus.exams x
   JOIN campus.report_cards r ON (r.school_id,r.exam_id,r.issue)=(x.school_id,x.id,x.issue)
   JOIN campus.annual_enrolments a ON (a.school_id,a.id)=(r.school_id,r.enrolment_id)
   JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
   JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(a.school_id,a.student_id) AND l.status='Verified'
   WHERE x.school_id=e.school_id AND x.id=(e.facts->>'examId')::uuid AND x.published
    AND x.issue=(e.facts->>'issue')::int;
  RETURN;
 ELSIF e.event='Notice' THEN
  SELECT * INTO n FROM campus.notices WHERE school_id=e.school_id AND id=(e.facts->>'noticeId')::uuid
   AND active AND audience IN ('Everyone','Families') AND campus.school_day() BETWEEN starts AND coalesce(ends,'infinity');
  IF NOT FOUND THEN RETURN; END IF;
  -- One alert per guardian, however many children they have in the school.
  RETURN QUERY SELECT DISTINCT ON (l.guardian_id) a.student_id,l.guardian_id,
    jsonb_build_object('title',n.title,'body',n.body,'student',s.name)
   FROM campus.annual_enrolments a
   JOIN campus.students s ON (s.school_id,s.id)=(a.school_id,a.student_id)
   JOIN campus.student_guardians l ON (l.school_id,l.student_id)=(a.school_id,a.student_id) AND l.status='Verified'
   WHERE a.school_id=e.school_id AND a.active AND (n.grade IS NULL OR a.grade=n.grade)
    AND (n.branch_id IS NULL OR a.branch_id=n.branch_id)
   ORDER BY l.guardian_id,a.grade DESC,s.name;
  RETURN;
 END IF;
 RETURN QUERY SELECT l.student_id,l.guardian_id,e.facts FROM campus.student_guardians l
  WHERE l.school_id=e.school_id AND l.student_id=e.student_id AND l.status='Verified'
   AND (NOT e.facts ? 'guardian' OR l.guardian_id=(e.facts->>'guardian')::uuid);
END $$;
