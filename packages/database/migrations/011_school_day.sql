-- Subjects, rooms, the weekly timetable, daily attendance and student leave.
-- Class teachers are staff members assigned to a section.
CREATE TABLE campus.section_teachers (
  school_id text NOT NULL, section_id uuid NOT NULL,
  teacher text,
  version integer NOT NULL DEFAULT 1 CHECK(version>0),
  PRIMARY KEY(school_id,section_id),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,teacher) REFERENCES campus.memberships
);

CREATE FUNCTION campus.academic_reader() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
  AND user_id=campus.user_ctx() AND active AND coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin','Education User'])
$$;
CREATE FUNCTION campus.academic_manager() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.memberships WHERE school_id=campus.school_ctx()
  AND user_id=campus.user_ctx() AND active AND coalesce(profiles,ARRAY[access_role]) && ARRAY['Admin','ERP Admin'])
$$;
-- Administrators act for every section. A class teacher acts only for their own.
CREATE FUNCTION campus.runs_section(section uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.academic_manager() OR (campus.academic_reader() AND EXISTS(SELECT FROM campus.section_teachers t
  WHERE t.school_id=campus.school_ctx() AND t.section_id=section AND t.teacher=campus.user_ctx()))
$$;
CREATE FUNCTION campus.runs_enrolment(enrolment uuid) RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS $$
 SELECT campus.academic_manager() OR (campus.academic_reader() AND EXISTS(SELECT FROM campus.placements p
  JOIN campus.section_teachers t ON (t.school_id,t.section_id)=(p.school_id,p.section_id)
  WHERE p.school_id=campus.school_ctx() AND p.enrolment_id=enrolment AND t.teacher=campus.user_ctx()))
$$;
-- Names for the timetable. Only people with a school role can be given classes.
CREATE FUNCTION campus.teachers() RETURNS TABLE(login text, name text, eligible boolean)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT m.user_id,m.display_name,
  m.active AND coalesce(m.profiles,ARRAY[m.access_role]) && ARRAY['Admin','ERP Admin','Education User']
 FROM campus.memberships m WHERE m.school_id=campus.school_ctx() AND EXISTS(
  SELECT FROM campus.memberships a WHERE a.school_id=campus.school_ctx() AND a.user_id=campus.user_ctx()
   AND a.active AND coalesce(a.profiles,ARRAY[a.access_role]) && ARRAY['Admin','ERP Admin','Education User'])
$$;
REVOKE ALL ON FUNCTION campus.academic_reader(),campus.academic_manager(),campus.runs_section(uuid),
 campus.runs_enrolment(uuid),campus.teachers() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.academic_reader(),campus.academic_manager(),campus.runs_section(uuid),
 campus.runs_enrolment(uuid),campus.teachers() TO campus_api;

CREATE TABLE campus.subjects (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 60),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id)
);
CREATE UNIQUE INDEX subject_names ON campus.subjects(school_id,lower(name));
CREATE TABLE campus.rooms (
  school_id text NOT NULL REFERENCES campus.schools, id uuid NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
  capacity integer NOT NULL CHECK(capacity BETWEEN 1 AND 999),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1,
  PRIMARY KEY(school_id,id)
);
CREATE UNIQUE INDEX room_names ON campus.rooms(school_id,lower(name));

-- Working days use ISO numbers, where Monday is 1 and Sunday is 7.
CREATE TABLE campus.school_weeks (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  days smallint[] NOT NULL CHECK(cardinality(days) BETWEEN 1 AND 7 AND days <@ ARRAY[1,2,3,4,5,6,7]::smallint[]),
  version integer NOT NULL DEFAULT 1
);
CREATE TABLE campus.periods (
  school_id text NOT NULL REFERENCES campus.schools,
  number smallint NOT NULL CHECK(number BETWEEN 1 AND 12),
  starts time NOT NULL, ends time NOT NULL,
  PRIMARY KEY(school_id,number),
  CHECK(starts<ends)
);
CREATE TABLE campus.holidays (
  school_id text NOT NULL REFERENCES campus.schools,
  day date NOT NULL,
  name text NOT NULL CHECK(length(name) BETWEEN 2 AND 80),
  PRIMARY KEY(school_id,day)
);

-- The year is repeated so the keys stop a teacher or room being in two places at once.
ALTER TABLE campus.sections ADD UNIQUE(school_id,id,year);
CREATE TABLE campus.timetable_lessons (
  school_id text NOT NULL, section_id uuid NOT NULL, year integer NOT NULL,
  weekday smallint NOT NULL CHECK(weekday BETWEEN 1 AND 7),
  period smallint NOT NULL,
  subject_id uuid NOT NULL, teacher text, room_id uuid,
  stamp uuid NOT NULL DEFAULT gen_random_uuid(),
  PRIMARY KEY(school_id,section_id,weekday,period),
  CONSTRAINT teacher_clash UNIQUE(school_id,year,weekday,period,teacher),
  CONSTRAINT room_clash UNIQUE(school_id,year,weekday,period,room_id),
  FOREIGN KEY(school_id,section_id,year) REFERENCES campus.sections(school_id,id,year),
  FOREIGN KEY(school_id,period) REFERENCES campus.periods,
  FOREIGN KEY(school_id,subject_id) REFERENCES campus.subjects,
  FOREIGN KEY(school_id,room_id) REFERENCES campus.rooms,
  FOREIGN KEY(school_id,teacher) REFERENCES campus.memberships
);

CREATE TABLE campus.attendance_registers (
  school_id text NOT NULL, section_id uuid NOT NULL, day date NOT NULL,
  version integer NOT NULL CHECK(version>0),
  actor text NOT NULL,
  updated timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,section_id,day),
  FOREIGN KEY(school_id,section_id) REFERENCES campus.sections,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
CREATE INDEX registers_by_day ON campus.attendance_registers(school_id,day);
-- A student has one mark a day, even after a move between sections.
CREATE TABLE campus.attendance_marks (
  school_id text NOT NULL, enrolment_id uuid NOT NULL, day date NOT NULL, section_id uuid NOT NULL,
  status text NOT NULL CHECK(status IN ('Present','Absent','Late','Half day','Leave')),
  PRIMARY KEY(school_id,enrolment_id,day),
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments,
  FOREIGN KEY(school_id,section_id,day) REFERENCES campus.attendance_registers
);
CREATE INDEX marks_by_register ON campus.attendance_marks(school_id,section_id,day);
-- A class teacher cannot read other sections, so this only says that a mark exists there.
CREATE FUNCTION campus.marked_elsewhere(enrolment uuid, section uuid, d date) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.attendance_marks m WHERE m.school_id=campus.school_ctx()
  AND m.enrolment_id=enrolment AND m.day=d AND m.section_id<>section)
$$;
REVOKE ALL ON FUNCTION campus.marked_elsewhere(uuid,uuid,date) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.marked_elsewhere(uuid,uuid,date) TO campus_api;
-- Each save keeps the full register, so a correction never hides the earlier marks.
CREATE TABLE campus.attendance_revisions (
  school_id text NOT NULL, section_id uuid NOT NULL, day date NOT NULL, version integer NOT NULL,
  actor text NOT NULL, marks jsonb NOT NULL,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,section_id,day,version),
  FOREIGN KEY(school_id,section_id,day) REFERENCES campus.attendance_registers,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);

CREATE TABLE campus.student_leave (
  school_id text NOT NULL, id uuid NOT NULL, enrolment_id uuid NOT NULL,
  from_day date NOT NULL, to_day date NOT NULL,
  reason text NOT NULL CHECK(length(reason) BETWEEN 3 AND 200),
  status text NOT NULL DEFAULT 'Pending' CHECK(status IN ('Pending','Approved','Rejected','Cancelled')),
  requested_by text NOT NULL, decided_by text,
  version integer NOT NULL DEFAULT 1,
  created timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY(school_id,id),
  FOREIGN KEY(school_id,enrolment_id) REFERENCES campus.annual_enrolments,
  FOREIGN KEY(school_id,requested_by) REFERENCES campus.memberships,
  FOREIGN KEY(school_id,decided_by) REFERENCES campus.memberships,
  CHECK(to_day>=from_day),
  CHECK((status='Pending')=(decided_by IS NULL))
);
CREATE INDEX leave_by_enrolment ON campus.student_leave(school_id,enrolment_id);

-- A usual starting week for every school. Administrators can change it.
CREATE FUNCTION campus.default_school_week() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.school_weeks(school_id,days) VALUES(NEW.id,ARRAY[1,2,3,4,5,6]);
 INSERT INTO campus.periods(school_id,number,starts,ends) SELECT NEW.id,n,s::time,e::time FROM (VALUES
  (1,'09:00','09:40'),(2,'09:40','10:20'),(3,'10:35','11:15'),(4,'11:15','11:55'),
  (5,'12:35','13:15'),(6,'13:15','13:55'),(7,'14:05','14:45'),(8,'14:45','15:25')) x(n,s,e);
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.default_school_week() FROM PUBLIC;
CREATE TRIGGER default_school_week AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.default_school_week();
INSERT INTO campus.school_weeks(school_id,days) SELECT id,ARRAY[1,2,3,4,5,6] FROM campus.schools;
INSERT INTO campus.periods(school_id,number,starts,ends) SELECT c.id,n,s::time,e::time FROM campus.schools c CROSS JOIN (VALUES
  (1,'09:00','09:40'),(2,'09:40','10:20'),(3,'10:35','11:15'),(4,'11:15','11:55'),
  (5,'12:35','13:15'),(6,'13:15','13:55'),(7,'14:05','14:45'),(8,'14:45','15:25')) x(n,s,e);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['section_teachers','subjects','rooms','school_weeks','periods','holidays','timetable_lessons',
   'attendance_registers','attendance_marks','attendance_revisions','student_leave'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY',t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['section_teachers','subjects','rooms','school_weeks','periods','holidays','timetable_lessons'] LOOP
  EXECUTE format('CREATE POLICY school_day_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_reader()))',t);
  EXECUTE format('CREATE POLICY school_day_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
  EXECUTE format('CREATE POLICY school_day_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))
    WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['periods','holidays','timetable_lessons'] LOOP
  EXECUTE format('CREATE POLICY school_day_delete ON campus.%I FOR DELETE TO campus_api USING (
    school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['attendance_registers','attendance_marks','attendance_revisions'] LOOP
  EXECUTE format('CREATE POLICY register_read ON campus.%I FOR SELECT TO campus_api USING (
    school_id=campus.school_ctx() AND campus.runs_section(section_id))',t);
  EXECUTE format('CREATE POLICY register_insert ON campus.%I FOR INSERT TO campus_api WITH CHECK (
    school_id=campus.school_ctx() AND campus.runs_section(section_id))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['attendance_registers','attendance_marks'] LOOP
  EXECUTE format('CREATE POLICY register_update ON campus.%I FOR UPDATE TO campus_api USING (
    school_id=campus.school_ctx() AND campus.runs_section(section_id))
    WITH CHECK (school_id=campus.school_ctx() AND campus.runs_section(section_id))',t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['attendance_registers','attendance_revisions'] LOOP
  EXECUTE format('CREATE POLICY own_marks ON campus.%I AS RESTRICTIVE FOR INSERT TO campus_api
    WITH CHECK (actor=campus.user_ctx())',t);
 END LOOP;
END $$;
CREATE POLICY own_changes ON campus.attendance_registers AS RESTRICTIVE FOR UPDATE TO campus_api
 USING (true) WITH CHECK (actor=campus.user_ctx());
CREATE POLICY leave_read ON campus.student_leave FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx() AND campus.runs_enrolment(enrolment_id));
CREATE POLICY leave_insert ON campus.student_leave FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.runs_enrolment(enrolment_id) AND requested_by=campus.user_ctx());
CREATE POLICY leave_update ON campus.student_leave FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.runs_enrolment(enrolment_id) AND status IN ('Pending','Approved'))
 WITH CHECK (school_id=campus.school_ctx() AND campus.runs_enrolment(enrolment_id) AND decided_by=campus.user_ctx());

GRANT SELECT ON campus.section_teachers,campus.subjects,campus.rooms,campus.school_weeks,campus.periods,campus.holidays,
 campus.timetable_lessons,campus.attendance_registers,campus.attendance_marks,campus.attendance_revisions,campus.student_leave TO campus_api;
GRANT INSERT(school_id,section_id,teacher),UPDATE(teacher,version) ON campus.section_teachers TO campus_api;
GRANT INSERT(school_id,id,name),UPDATE(name,active,version) ON campus.subjects TO campus_api;
GRANT INSERT(school_id,id,name,capacity),UPDATE(name,capacity,active,version) ON campus.rooms TO campus_api;
GRANT UPDATE(days,version) ON campus.school_weeks TO campus_api;
GRANT INSERT,UPDATE(starts,ends),DELETE ON campus.periods TO campus_api;
GRANT INSERT,DELETE ON campus.holidays TO campus_api;
GRANT INSERT(school_id,section_id,year,weekday,period,subject_id,teacher,room_id),UPDATE(subject_id,teacher,room_id,stamp),
 DELETE ON campus.timetable_lessons TO campus_api;
GRANT INSERT(school_id,section_id,day,version,actor),UPDATE(version,actor,updated) ON campus.attendance_registers TO campus_api;
GRANT INSERT,UPDATE(status) ON campus.attendance_marks TO campus_api;
GRANT INSERT(school_id,section_id,day,version,actor,marks) ON campus.attendance_revisions TO campus_api;
GRANT INSERT(school_id,id,enrolment_id,from_day,to_day,reason,requested_by),UPDATE(status,decided_by,version) ON campus.student_leave TO campus_api;
