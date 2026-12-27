-- What the load tests on a real server found in the staff screens. See docs/load-tests.md.

-- The classes a teacher gives lessons in. The rules below read this list once for a query. Before, they
-- asked campus.teaches() again for every row, which took most of the time of a teacher's screens.
CREATE FUNCTION campus.my_classes() RETURNS TABLE(section uuid, subject uuid)
LANGUAGE sql STABLE ROWS 10 SET search_path=pg_catalog AS $$
 SELECT DISTINCT l.section_id,l.subject_id FROM campus.timetable_lessons l
 WHERE l.school_id=campus.school_ctx() AND l.teacher=campus.user_ctx() AND (SELECT campus.has_role(ARRAY['Education User']))
$$;
REVOKE ALL ON FUNCTION campus.my_classes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.my_classes() TO campus_api;

-- The same people as campus.marks_class(), campus.teaches() and campus.marks_work() allow.
ALTER POLICY work_read ON campus.learning_work USING (school_id=campus.school_ctx() AND (
 (SELECT campus.has_role(ARRAY['Batch Evaluator']) OR campus.learning_manager())
 OR (section_id,subject_id) IN (SELECT c.section,c.subject FROM campus.my_classes() c)));
ALTER POLICY post_read ON campus.learning_posts USING (school_id=campus.school_ctx() AND (
 (SELECT campus.learning_manager())
 OR (section_id,subject_id) IN (SELECT c.section,c.subject FROM campus.my_classes() c)));
-- Row security on learning_work applies inside these rules, so they need no rule of their own.
ALTER POLICY submission_read ON campus.learning_submissions USING (school_id=campus.school_ctx()
 AND EXISTS(SELECT FROM campus.learning_work w WHERE w.school_id=campus.school_ctx() AND w.id=work_id));
ALTER POLICY attempt_read ON campus.learning_attempts USING (school_id=campus.school_ctx()
 AND EXISTS(SELECT FROM campus.learning_work w WHERE w.school_id=campus.school_ctx() AND w.id=work_id));
ALTER POLICY attachment_read ON campus.learning_attachments USING (school_id=campus.school_ctx()
 AND (SELECT campus.learning_staff()) AND (work_id IS NULL
  OR EXISTS(SELECT FROM campus.learning_work w WHERE w.school_id=campus.school_ctx() AND w.id=work_id)));

-- Most sections have no branch, and then there is nothing to look up.
CREATE OR REPLACE FUNCTION campus.section_label(name text, branch uuid) RETURNS text
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF branch IS NULL THEN RETURN name; END IF;
 RETURN name||coalesce((SELECT ', '||b.name FROM campus.branches b
  WHERE b.school_id=campus.school_ctx() AND b.id=branch
   AND EXISTS(SELECT FROM campus.branches o WHERE o.school_id=b.school_id AND o.id<>b.id)),'');
END $$;
