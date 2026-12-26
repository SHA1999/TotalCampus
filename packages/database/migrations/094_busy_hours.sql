-- What the load tests of docs/load-tests.md found.

-- A function in plain SQL is planned again at each call, and here planning took longer than the work.
-- PL/pgSQL keeps the plan for as long as the connection lives. `here` is a variable, so that the plan fits
-- any school. With campus.school_ctx() in its place, the plan would fit only the first school that asked:
-- one made for a school with three students reads the whole table in a school with a thousand.
CREATE OR REPLACE FUNCTION campus.family_children()
 RETURNS TABLE(id uuid, name text, relationship text, "admissionNo" text, "enrolmentId" uuid, active boolean, year integer, grade integer, section text, "sectionId" uuid, roll integer)
 LANGUAGE plpgsql
 STABLE SECURITY DEFINER
 SET search_path=pg_catalog
 SET plan_cache_mode=force_generic_plan
AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx();
BEGIN
 RETURN QUERY SELECT s.id,s.name,f.relationship,campus.admission_label(x.admission_no,s.own_admission_no),
  a.id,a.active,a.year,a.grade,c.name,c.id,p.roll
 FROM campus.family_students() f
 JOIN campus.students s ON s.school_id=here AND s.id=f.student_id
 JOIN campus.enrolments x ON (x.school_id,x.id)=(s.school_id,s.origin_enrolment_id)
 JOIN LATERAL (SELECT * FROM campus.annual_enrolments e WHERE (e.school_id,e.student_id)=(s.school_id,s.id)
  ORDER BY e.active DESC,e.year DESC NULLS LAST,e.created DESC LIMIT 1) a ON true
 LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
 LEFT JOIN campus.sections c ON (c.school_id,c.id)=(p.school_id,p.section_id);
END $$;

-- A family has a few children. PostgreSQL expected 1,000 and read whole tables to find them.
ALTER FUNCTION campus.family_students() ROWS 3;
ALTER FUNCTION campus.family_children() ROWS 3;

-- The buses of the children in this family, without where they are. `stamp` changes when the route, its
-- open trip or the place of the school does, so the API can use one answer about a bus for every family on it.
CREATE FUNCTION campus.family_routes() RETURNS TABLE(student uuid, school text, route uuid, stop text, stamp text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog
 SET plan_cache_mode=force_generic_plan AS $$
#variable_conflict use_column
DECLARE here text := campus.school_ctx(); today date := campus.school_day();
BEGIN
 RETURN QUERY SELECT c.id,g.school_id,g.id,v.stop,concat_ws('/',g.xmin::text,t.xmin::text,today::text,
   (SELECT string_agg(p.xmin::text,'/' ORDER BY p.branch_id) FROM campus.school_places p WHERE p.school_id=here))
 FROM campus.family_children() c
 JOIN campus.service_members v ON v.school_id=here AND v.student_id=c.id
 JOIN campus.service_groups g ON (g.school_id,g.id)=(v.school_id,v.group_id)
 LEFT JOIN campus.bus_trips t ON (t.school_id,t.route_id)=(g.school_id,g.id) AND t.ended IS NULL
 WHERE c.active AND v.kind='Transport' AND v.ends IS NULL AND v.starts<=today AND g.active
 ORDER BY c.grade DESC,c.name,c.id;
END $$;
REVOKE ALL ON FUNCTION campus.family_routes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_routes() TO campus_api;

-- The worker looks for fee reminders in each round. Bills that were reminded are now left out before
-- anything is worked out about them.
CREATE OR REPLACE FUNCTION campus.queue_fee_reminders() RETURNS integer
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE added integer; here text := campus.school_ctx(); today date := campus.school_day();
BEGIN
 INSERT INTO campus.notification_events(school_id,event,source,student_id,facts,due)
 WITH due AS MATERIALIZED (
  SELECT f.id,f.id||':'||f.due||':'||CASE WHEN f.due=today THEN 'day' ELSE 'soon' END AS source
  FROM campus.fee_bills f WHERE f.school_id=here AND f.cancel_entry IS NULL AND f.due BETWEEN today AND today+3
 ), fresh AS MATERIALIZED (
  SELECT * FROM due d WHERE NOT EXISTS(SELECT FROM campus.notification_events e
   WHERE e.school_id=here AND e.event='Fee due' AND e.source=d.source)
 )
 SELECT b.school_id,'Fee due',d.source,b.student_id,
  jsonb_build_object('student',s.name,'bill',b.label,'amount',campus.rupees(b.outstanding),'due',campus.pretty_day(b.due)),today
 FROM fresh d JOIN campus.fee_balances b ON b.school_id=here AND b.bill_id=d.id
 JOIN campus.students s ON (s.school_id,s.id)=(b.school_id,b.student_id)
 WHERE b.outstanding>0
 ON CONFLICT DO NOTHING;
 GET DIAGNOSTICS added = ROW_COUNT;
 RETURN added;
END $$;
CREATE INDEX bills_due ON campus.fee_bills(school_id,due) WHERE cancel_entry IS NULL;

-- `skip` names the channels whose service must not get more just now.
DROP FUNCTION campus.claim_notification();
CREATE FUNCTION campus.claim_notification(skip text[])
 RETURNS TABLE(id uuid, channel text, destination text, subject text, body text, facts jsonb, template text)
 LANGUAGE plpgsql
 SECURITY DEFINER
 SET search_path=pg_catalog
AS $$
DECLARE item campus.notifications;
BEGIN
 SELECT * INTO item FROM campus.notifications n WHERE n.school_id=campus.school_ctx() AND n.status='Queued' AND n.channel<>'Phone'
   AND n.channel<>ALL(skip)
  ORDER BY n.created LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 IF EXISTS(SELECT FROM campus.student_guardians l JOIN campus.guardians g ON (g.school_id,g.id)=(l.school_id,l.guardian_id)
    WHERE l.school_id=item.school_id AND l.student_id=item.student_id AND l.guardian_id=item.guardian_id AND l.status='Verified'
     AND CASE WHEN item.channel='Email' THEN g.email ELSE g.phone END=item.destination)
  AND NOT EXISTS(SELECT FROM campus.notification_optouts o WHERE (o.school_id,o.guardian_id,o.event,o.channel)=
    (item.school_id,item.guardian_id,item.event,item.channel))
  AND EXISTS(SELECT FROM campus.notification_settings() s WHERE s.event=item.event AND s.channel=item.channel AND s.enabled)
 THEN
  UPDATE campus.notifications n SET status='Sending',updated=now() WHERE n.school_id=item.school_id AND n.id=item.id;
  RETURN QUERY SELECT item.id,item.channel,item.destination,item.subject,item.body,item.facts,
   coalesce((SELECT t.provider_template FROM campus.notification_templates t
    WHERE (t.school_id,t.event,t.channel)=(item.school_id,item.event,item.channel)),'');
 ELSE
  UPDATE campus.notifications n SET status='Blocked',detail='The address, link, opt-out or template changed before sending.',
   updated=now() WHERE n.school_id=item.school_id AND n.id=item.id;
 END IF;
END $$;
REVOKE ALL ON FUNCTION campus.claim_notification(text[]) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.claim_notification(text[]) TO campus_worker;

-- The service said that it is too busy. Nothing was sent, so the message waits for its turn again.
CREATE FUNCTION campus.return_notification(item uuid) RETURNS void
LANGUAGE sql SECURITY DEFINER SET search_path=pg_catalog AS $$
 UPDATE campus.notifications SET updated=now(),tries=tries+1,
  status=CASE WHEN tries<20 THEN 'Queued' ELSE 'Skipped' END,
  detail=CASE WHEN tries<20 THEN '' ELSE 'The provider was too busy each time.' END
 WHERE school_id=campus.school_ctx() AND id=item AND status='Sending'
$$;
REVOKE ALL ON FUNCTION campus.return_notification(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.return_notification(uuid) TO campus_worker;
