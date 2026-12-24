-- Live buses. A driver signs in on a phone, starts a trip and shares where the bus is until it ends.

-- Drivers work for the school but have no business in its records, so they are kept out like families.
ALTER TABLE campus.memberships DROP CONSTRAINT member_profiles;
ALTER TABLE campus.memberships ADD CONSTRAINT member_profiles
 CHECK (profiles IS NULL OR (cardinality(profiles) BETWEEN 1 AND 22 AND profiles <@ ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor','ERP Admin','Education User','Accounts Manager','Accounts User','Moderator','Course Creator','Batch Evaluator','LMS Student','HR Manager','HR User','Leave Approver','Employee','Parent','Student','Driver']));
CREATE OR REPLACE FUNCTION campus.family_only() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
   AND user_id=campus.user_ctx() AND profiles <@ ARRAY['Parent','Student','Driver'])
$$;
CREATE OR REPLACE FUNCTION campus.staff_session() RETURNS boolean LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx()
   AND active AND NOT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student','Driver'])
$$;
CREATE OR REPLACE FUNCTION campus.directory() RETURNS TABLE (login text, name text, role text, active boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT user_id,display_name,access_role,active FROM campus.memberships
 WHERE school_id=campus.school_ctx() AND EXISTS(
  SELECT FROM campus.memberships WHERE school_id=campus.school_ctx() AND user_id=campus.user_ctx() AND active
   AND NOT coalesce(profiles,ARRAY[access_role]) <@ ARRAY['Parent','Student','Driver']
 )
$$;
CREATE OR REPLACE FUNCTION campus.app_directory() RETURNS TABLE(login text, profiles text[], contractor boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id, CASE WHEN a.access_role='Admin' THEN coalesce(m.profiles,ARRAY[m.access_role]) END,
  coalesce('CRM Contractor'=ANY(m.profiles),false)
 FROM campus.memberships m JOIN campus.memberships a ON a.school_id=m.school_id
 WHERE m.school_id=campus.school_ctx() AND a.user_id=campus.user_ctx() AND a.active
 AND NOT coalesce(a.profiles,ARRAY[a.access_role]) <@ ARRAY['Parent','Student','Driver']
 AND (a.access_role='Admin' OR m.profiles IS NULL OR m.profiles && ARRAY['Admin','CRM Admin','CRM Manager','CRM User','CRM Contractor','Viewer','Counsellor'])
$$;

-- The sign-in that drives a route. `contact` stays the name that families see.
ALTER TABLE campus.service_groups ADD COLUMN driver text,
 ADD FOREIGN KEY(school_id,driver) REFERENCES campus.memberships,
 ADD CONSTRAINT route_driver CHECK(driver IS NULL OR kind='Transport');
GRANT INSERT(driver),UPDATE(driver) ON campus.service_groups TO campus_api;

-- Where the school is on the map.
CREATE TABLE campus.school_places (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  lat double precision NOT NULL CHECK(lat BETWEEN -90 AND 90),
  lng double precision NOT NULL CHECK(lng BETWEEN -180 AND 180),
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE campus.bus_trips (
  school_id text NOT NULL, id uuid NOT NULL, route_id uuid NOT NULL,
  kind text NOT NULL DEFAULT 'Transport' CHECK(kind='Transport'),
  direction text NOT NULL CHECK(direction IN ('Pickup','Drop')),
  driver text NOT NULL,
  -- The stops in the order of this trip, as they were when it started.
  stops jsonb NOT NULL CHECK(jsonb_typeof(stops)='array'),
  passed smallint NOT NULL DEFAULT 0 CHECK(passed BETWEEN 0 AND 41),
  started timestamptz NOT NULL DEFAULT now(), ended timestamptz,
  -- Only the latest position is kept, and it goes when the trip ends.
  lat double precision CHECK(lat BETWEEN -90 AND 90),
  lng double precision CHECK(lng BETWEEN -180 AND 180),
  heading real CHECK(heading>=0 AND heading<=360),
  located timestamptz,
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,route_id,kind) REFERENCES campus.service_groups(school_id,id,kind),
  FOREIGN KEY(school_id,driver) REFERENCES campus.memberships,
  CHECK(num_nonnulls(lat,lng,located) IN (0,3)),
  CHECK(ended IS NULL OR lat IS NULL)
);
CREATE UNIQUE INDEX one_open_trip ON campus.bus_trips(school_id,route_id) WHERE ended IS NULL;
CREATE INDEX route_trips ON campus.bus_trips(school_id,route_id,started DESC);

-- True for the driver whom the office chose for this route.
CREATE FUNCTION campus.drives(route uuid) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.service_groups g JOIN campus.memberships m ON (m.school_id,m.user_id)=(g.school_id,g.driver)
  WHERE g.school_id=campus.school_ctx() AND g.id=route AND g.driver=campus.user_ctx() AND g.active
   AND m.active AND 'Driver'=ANY(m.profiles))
$$;
REVOKE ALL ON FUNCTION campus.drives(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.drives(uuid) TO campus_api;

ALTER TABLE campus.school_places ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.school_places FORCE ROW LEVEL SECURITY;
CREATE POLICY place_read ON campus.school_places FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.service_reader()));
CREATE POLICY place_insert ON campus.school_places FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()));
CREATE POLICY place_update ON campus.school_places FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()));
GRANT SELECT,INSERT(school_id,lat,lng),UPDATE(lat,lng,version) ON campus.school_places TO campus_api;

ALTER TABLE campus.bus_trips ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.bus_trips FORCE ROW LEVEL SECURITY;
CREATE POLICY trip_read ON campus.bus_trips FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND ((SELECT campus.service_reader()) OR campus.drives(route_id)));
CREATE POLICY trip_start ON campus.bus_trips FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND driver=campus.user_ctx() AND campus.drives(route_id));
-- A trip that ended is history.
CREATE POLICY trip_change ON campus.bus_trips FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND ended IS NULL AND campus.drives(route_id))
 WITH CHECK (school_id=campus.school_ctx() AND campus.drives(route_id));
GRANT SELECT,INSERT(school_id,id,route_id,direction,driver,stops),
 UPDATE(passed,ended,lat,lng,heading,located) ON campus.bus_trips TO campus_api;

-- What a screen needs to show one bus. A trip that nobody ended stops counting after four hours.
CREATE FUNCTION campus.bus_state(route uuid) RETURNS jsonb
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
  'trip',(SELECT jsonb_build_object('id',t.id,'direction',t.direction,'started',t.started,'stops',t.stops,'passed',t.passed,
     'lat',t.lat,'lng',t.lng,'heading',t.heading,'age',extract(epoch FROM now()-t.located)::int) FROM campus.bus_trips t
    WHERE (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL AND t.started>now()-interval '4 hours'))
 FROM campus.service_groups g
 WHERE g.school_id=campus.school_ctx() AND g.id=route AND g.kind='Transport' AND g.active
$$;
-- The bus of a student who is linked to this sign-in and has a place on it now.
CREATE FUNCTION campus.family_bus(student uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT campus.bus_state(v.group_id)||jsonb_build_object('stop',v.stop)
 FROM campus.family_children() c JOIN campus.service_members v ON v.school_id=campus.school_ctx() AND v.student_id=c.id
 WHERE c.id=student AND v.kind='Transport' AND v.ends IS NULL AND v.starts<=campus.school_day()
$$;
-- Any bus, for staff who may read transport and for the driver of the route. Counts the riders of each stop.
CREATE FUNCTION campus.work_bus(route uuid) RETURNS jsonb
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT campus.bus_state(route)||jsonb_build_object('riders',(SELECT coalesce(jsonb_object_agg(r.stop,r.n),'{}')
   FROM (SELECT v.stop,count(*) AS n FROM campus.service_members v
    WHERE v.school_id=campus.school_ctx() AND v.group_id=route AND v.ends IS NULL GROUP BY v.stop) r))
 WHERE campus.service_reader() OR campus.drives(route)
$$;
CREATE FUNCTION campus.driver_routes() RETURNS TABLE(id uuid)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT g.id FROM campus.service_groups g WHERE g.school_id=campus.school_ctx() AND g.kind='Transport'
  AND g.driver=campus.user_ctx() AND campus.drives(g.id) ORDER BY g.name,g.id
$$;
-- Sign-ins that can drive, for the person who sets up routes.
CREATE FUNCTION campus.bus_drivers() RETURNS TABLE(login text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name FROM campus.memberships m
 WHERE m.school_id=campus.school_ctx() AND m.active AND 'Driver'=ANY(m.profiles) AND campus.academic_manager()
 ORDER BY m.display_name,m.user_id
$$;
REVOKE ALL ON FUNCTION campus.bus_state(uuid),campus.family_bus(uuid),campus.work_bus(uuid),campus.driver_routes(),
 campus.bus_drivers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_bus(uuid),campus.work_bus(uuid),campus.driver_routes(),campus.bus_drivers() TO campus_api;
