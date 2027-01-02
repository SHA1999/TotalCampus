-- Captions of an uploaded video, as one WebVTT file beside it. See docs/learning.md.
CREATE TABLE campus.learning_captions (
  school_id text NOT NULL, file_id uuid NOT NULL,
  name text NOT NULL CHECK (length(name) BETWEEN 1 AND 160),
  bytes integer NOT NULL CHECK (bytes BETWEEN 1 AND 600000),
  object_key text NOT NULL UNIQUE,
  actor text NOT NULL, updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,file_id),
  FOREIGN KEY(school_id,file_id) REFERENCES campus.learning_files ON DELETE CASCADE,
  CONSTRAINT own_object CHECK (starts_with(object_key,school_id||'/learning/'||file_id||'/'))
);
ALTER TABLE campus.learning_captions ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.learning_captions FORCE ROW LEVEL SECURITY;

-- Staff who uploaded a video, or who may change a place that shows it. A student's answer gets none.
CREATE FUNCTION campus.captions_video(video uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.learning_staff() AND EXISTS(SELECT FROM campus.learning_files f
  WHERE f.school_id=campus.school_ctx() AND f.id=video AND f.ready AND f.kind LIKE 'video/%' AND (f.owner=campus.user_ctx()
   OR EXISTS(SELECT FROM campus.learning_attachments a WHERE a.school_id=f.school_id AND a.file_id=f.id AND a.enrolment_id IS NULL
    AND campus.attaches(a.lesson_id,a.work_id,a.section_id,a.day,a.period))
   OR EXISTS(SELECT FROM campus.library_items i WHERE i.school_id=f.school_id AND i.file_id=f.id AND campus.edits_library(i.actor))))
$$;
REVOKE ALL ON FUNCTION campus.captions_video(uuid) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.captions_video(uuid) TO campus_api;

-- Whoever can open the video can read its captions.
CREATE POLICY captions_read ON campus.learning_captions FOR SELECT TO campus_api USING (school_id=campus.school_ctx()
 AND EXISTS(SELECT FROM campus.learning_files f WHERE f.school_id=learning_captions.school_id AND f.id=learning_captions.file_id));
CREATE POLICY captions_insert ON campus.learning_captions FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx() AND campus.captions_video(file_id));
CREATE POLICY captions_update ON campus.learning_captions FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.captions_video(file_id))
 WITH CHECK (school_id=campus.school_ctx() AND actor=campus.user_ctx() AND campus.captions_video(file_id));
CREATE POLICY captions_delete ON campus.learning_captions FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.captions_video(file_id));
GRANT SELECT,DELETE,INSERT(school_id,file_id,name,bytes,object_key,actor),UPDATE(name,bytes,object_key,actor,updated)
 ON campus.learning_captions TO campus_api;

CREATE TRIGGER queue_object_deletion AFTER DELETE OR UPDATE OF object_key ON campus.learning_captions
 FOR EACH ROW EXECUTE FUNCTION campus.queue_object_deletion();
