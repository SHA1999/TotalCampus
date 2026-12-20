-- School news on the My apps home page. A notice now has a kind, can be pinned as the home page
-- banner, and an event can name the day it happens. Existing notices become plain announcements.
ALTER TABLE campus.notices
  ADD COLUMN kind text NOT NULL DEFAULT 'Announcement' CHECK(kind IN ('Announcement','News','Event')),
  ADD COLUMN pinned boolean NOT NULL DEFAULT false,
  ADD COLUMN event_on date,
  ADD CONSTRAINT event_day CHECK(event_on IS NULL OR kind='Event');

GRANT INSERT(kind,pinned,event_on),UPDATE(kind,pinned,event_on) ON campus.notices TO campus_api;

-- Families see the same fields as staff. The return type changes, so the function is replaced.
DROP FUNCTION campus.family_notices();
CREATE FUNCTION campus.family_notices() RETURNS TABLE(id uuid, title text, body text, audience text, grade integer,
 starts text, ends text, active boolean, version integer, kind text, pinned boolean, "eventOn" text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT n.id,n.title,n.body,n.audience,n.grade,n.starts::text,n.ends::text,n.active,n.version,
  n.kind,n.pinned,n.event_on::text FROM campus.notices n
 WHERE n.school_id=campus.school_ctx() AND n.active AND n.audience IN ('Everyone','Families')
  AND campus.school_day() BETWEEN n.starts AND coalesce(n.ends,'infinity')
  AND EXISTS(SELECT FROM campus.family_children() c WHERE n.grade IS NULL OR (c.active AND c.grade=n.grade))
 ORDER BY n.pinned DESC,n.starts DESC,n.created DESC,n.id LIMIT 50
$$;
REVOKE ALL ON FUNCTION campus.family_notices() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_notices() TO campus_api;
