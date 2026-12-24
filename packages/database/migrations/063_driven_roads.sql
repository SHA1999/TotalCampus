-- The way a bus really drove becomes the way of its route. The path of a trip is kept only until the
-- worker has learned from it, and what stays names no driver and no time.
CREATE TABLE campus.bus_tracks (
  school_id text NOT NULL, trip_id uuid NOT NULL,
  seen timestamptz NOT NULL DEFAULT now(),
  lat double precision NOT NULL CHECK(lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK(lng BETWEEN -180 AND 180),
  PRIMARY KEY(school_id,trip_id,seen),
  FOREIGN KEY(school_id,trip_id) REFERENCES campus.bus_trips(school_id,id) ON DELETE CASCADE
);
ALTER TABLE campus.bus_tracks ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.bus_tracks FORCE ROW LEVEL SECURITY;
-- Only the driver of an open trip adds to its path.
CREATE FUNCTION campus.on_trip(trip uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.bus_trips t WHERE t.school_id=campus.school_ctx() AND t.id=trip
  AND t.driver=campus.user_ctx() AND t.ended IS NULL AND t.started>now()-interval '4 hours')
$$;
REVOKE ALL ON FUNCTION campus.on_trip(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.on_trip(uuid) TO campus_api;
CREATE POLICY track_read ON campus.bus_tracks FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.on_trip(trip_id));
CREATE POLICY track_add ON campus.bus_tracks FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.on_trip(trip_id));
GRANT SELECT,INSERT(school_id,trip_id,lat,lng) ON campus.bus_tracks TO campus_api;
CREATE POLICY worker_tracks ON campus.bus_tracks TO campus_worker
 USING (school_id=campus.school_ctx()) WITH CHECK (school_id=campus.school_ctx());
GRANT SELECT,DELETE ON campus.bus_tracks TO campus_worker;

ALTER TABLE campus.bus_trips ADD COLUMN learned boolean NOT NULL DEFAULT false;
UPDATE campus.bus_trips SET learned=true WHERE ended IS NOT NULL;
CREATE INDEX trips_to_learn ON campus.bus_trips(school_id,started) WHERE NOT learned;
CREATE POLICY worker_trips ON campus.bus_trips TO campus_worker
 USING (school_id=campus.school_ctx()) WITH CHECK (school_id=campus.school_ctx());
GRANT SELECT(school_id,id,route_id,direction,stops,started,ended,learned),UPDATE(learned) ON campus.bus_trips TO campus_worker;

-- As before, with the path of the trip that is under way: [lat, lng, seconds] in order.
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
  'track',(SELECT jsonb_agg(jsonb_build_array(p.lat,p.lng,extract(epoch FROM p.seen)::bigint) ORDER BY p.seen)
    FROM campus.bus_tracks p JOIN campus.bus_trips t ON (t.school_id,t.id)=(p.school_id,p.trip_id)
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'),
  'trip',(SELECT jsonb_build_object('id',t.id,'direction',t.direction,'started',t.started,'stops',t.stops,'passed',t.passed,
     'lat',t.lat,'lng',t.lng,'heading',t.heading,'age',extract(epoch FROM now()-t.located)::int) FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'))
 FROM campus.service_groups g
 WHERE g.school_id=campus.school_ctx() AND g.id=route AND g.kind='Transport' AND g.active
$$;
