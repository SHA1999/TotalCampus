-- How many students each section has now, so a teacher sees how many a course reaches before publishing it.
-- Teachers cannot read enrolments, so this gives numbers only. Students without a section have a null one.
CREATE FUNCTION campus.class_sizes() RETURNS TABLE(year integer, grade integer, section uuid, students integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT a.year,a.grade,p.section_id,count(*)::int FROM campus.annual_enrolments a
 LEFT JOIN campus.placements p ON (p.school_id,p.enrolment_id)=(a.school_id,a.id)
 WHERE a.school_id=campus.school_ctx() AND a.active AND (SELECT campus.learning_staff())
 GROUP BY 1,2,3
$$;
REVOKE ALL ON FUNCTION campus.class_sizes() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.class_sizes() TO campus_api;
