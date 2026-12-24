-- The way along the roads for each bus route. The worker asks a routing server once for each new way
-- and keeps the answer, so no screen ever waits for that server.
CREATE TABLE campus.bus_roads (
  school_id text NOT NULL, route_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'Transport' CHECK(kind='Transport'),
  direction text NOT NULL CHECK(direction IN ('Pickup','Drop')),
  -- The places in the order of the trip, with the school first or last.
  points jsonb NOT NULL CHECK(jsonb_typeof(points)='array'),
  -- One entry between each two places: { km, line }, where the line is an encoded polyline.
  legs jsonb CHECK(jsonb_typeof(legs)='array'),
  tries smallint NOT NULL DEFAULT 0,
  due timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,route_id,direction),
  FOREIGN KEY(school_id,route_id,kind) REFERENCES campus.service_groups(school_id,id,kind) ON DELETE CASCADE
);
CREATE INDEX roads_wanted ON campus.bus_roads(school_id,due) WHERE legs IS NULL;
ALTER TABLE campus.bus_roads ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.bus_roads FORCE ROW LEVEL SECURITY;
CREATE POLICY worker_roads ON campus.bus_roads TO campus_worker
 USING (school_id=campus.school_ctx()) WITH CHECK (school_id=campus.school_ctx());
GRANT SELECT,UPDATE(legs,tries,due) ON campus.bus_roads TO campus_worker;

-- Notes which ways a route needs. An unchanged way keeps its answer.
CREATE FUNCTION campus.want_roads(school text, route uuid) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE way text; places jsonb; base jsonb;
BEGIN
 SELECT jsonb_build_object('lat',p.lat,'lng',p.lng) INTO base FROM campus.school_places p WHERE p.school_id=school;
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
CREATE FUNCTION campus.route_roads() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.want_roads(NEW.school_id,NEW.id);
 RETURN NULL;
END $$;
CREATE FUNCTION campus.school_roads() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM campus.want_roads(g.school_id,g.id) FROM campus.service_groups g
  WHERE g.school_id=NEW.school_id AND g.kind='Transport' AND g.active;
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.want_roads(text,uuid),campus.route_roads(),campus.school_roads() FROM PUBLIC;
CREATE TRIGGER route_roads AFTER INSERT OR UPDATE OF stops,active ON campus.service_groups
 FOR EACH ROW WHEN (NEW.kind='Transport') EXECUTE FUNCTION campus.route_roads();
CREATE TRIGGER school_roads AFTER INSERT OR UPDATE OF lat,lng ON campus.school_places
 FOR EACH ROW EXECUTE FUNCTION campus.school_roads();
SELECT campus.want_roads(school_id,id) FROM campus.service_groups WHERE kind='Transport' AND active;

-- As before, with the way of the trip that is under way.
CREATE OR REPLACE FUNCTION campus.bus_state(route uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT jsonb_build_object(
  'today',campus.school_day(),'time',to_char(now() AT TIME ZONE 'Asia/Kolkata','HH24:MI'),
  'route',jsonb_build_object('id',g.id,'name',g.name,'place',g.place,'contact',g.contact,'phone',g.phone),
  'stops',g.stops,
  'school',(SELECT jsonb_build_object('lat',p.lat,'lng',p.lng) FROM campus.school_places p WHERE p.school_id=g.school_id),
  'days',(SELECT to_jsonb(w.days) FROM campus.school_weeks w WHERE w.school_id=g.school_id),
  'holidays',(SELECT coalesce(jsonb_agg(h.day ORDER BY h.day),'[]') FROM campus.holidays h
    WHERE h.school_id=g.school_id AND h.day BETWEEN campus.school_day() AND campus.school_day()+60),
  'done',(SELECT coalesce(jsonb_agg(DISTINCT t.direction),'[]') FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NOT NULL
     AND (t.started AT TIME ZONE 'Asia/Kolkata')::date=campus.school_day()),
  'road',(SELECT jsonb_build_object('points',r.points,'legs',r.legs) FROM campus.bus_roads r JOIN campus.bus_trips t
     ON (t.school_id,t.route_id,t.direction)=(r.school_id,r.route_id,r.direction)
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND r.legs IS NOT NULL),
  'trip',(SELECT jsonb_build_object('id',t.id,'direction',t.direction,'started',t.started,'stops',t.stops,'passed',t.passed,
     'lat',t.lat,'lng',t.lng,'heading',t.heading,'age',extract(epoch FROM now()-t.located)::int) FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'))
 FROM campus.service_groups g
 WHERE g.school_id=campus.school_ctx() AND g.id=route AND g.kind='Transport' AND g.active
$$;
