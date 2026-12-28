-- The marks of one child lie a day apart in the table, among those of every other child. Reading a school
-- year of them took about 180 reads from the disk, close to a second on a server that has just started. With
-- the status inside the key, the marks of a child lie side by side and the table is not needed.
ALTER TABLE campus.attendance_marks DROP CONSTRAINT attendance_marks_pkey;
ALTER TABLE campus.attendance_marks ADD CONSTRAINT attendance_marks_pkey PRIMARY KEY (school_id,enrolment_id,day) INCLUDE (status);

-- PostgreSQL skips the table only for rows that a clean-up has seen. By default that waits for a fifth of
-- the table to be new, which is about two months of marks.
ALTER TABLE campus.attendance_marks SET (autovacuum_vacuum_insert_scale_factor=0.02);

-- The sections whose class teacher asks. The rules below read this list once for a query. Before, they
-- asked campus.runs_section() again for each student of a register. The same people are let in.
CREATE FUNCTION campus.my_registers() RETURNS SETOF uuid
LANGUAGE sql STABLE ROWS 3 SET search_path=pg_catalog AS $$
 SELECT t.section_id FROM campus.section_teachers t
 WHERE t.school_id=campus.school_ctx() AND t.teacher=campus.user_ctx() AND (SELECT campus.academic_reader())
$$;
REVOKE ALL ON FUNCTION campus.my_registers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.my_registers() TO campus_api;

ALTER POLICY register_read ON campus.attendance_registers USING (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_insert ON campus.attendance_registers WITH CHECK (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_update ON campus.attendance_registers USING (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers()))) WITH CHECK (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_read ON campus.attendance_marks USING (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_insert ON campus.attendance_marks WITH CHECK (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_update ON campus.attendance_marks USING (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers()))) WITH CHECK (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_read ON campus.attendance_revisions USING (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY register_insert ON campus.attendance_revisions WITH CHECK (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
ALTER POLICY cards_read ON campus.report_cards USING (school_id=campus.school_ctx() AND (
 (SELECT campus.academic_manager()) OR section_id IN (SELECT campus.my_registers())));
