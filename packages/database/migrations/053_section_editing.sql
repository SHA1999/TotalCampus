-- Sections can be renamed, resized and deleted, and students can leave a section without joining another.
ALTER TABLE campus.sections ADD COLUMN version integer NOT NULL DEFAULT 1 CHECK(version>0);

-- The history outlives a deleted section, so it says in words which section it was.
ALTER TABLE campus.academic_events ADD COLUMN detail text CHECK(length(detail) BETWEEN 1 AND 200);
ALTER TABLE campus.academic_events DROP CONSTRAINT academic_events_school_id_section_id_fkey;
ALTER TABLE campus.academic_events DROP CONSTRAINT academic_events_check;
ALTER TABLE campus.academic_events ADD CONSTRAINT academic_events_check CHECK (
  (action='Section created' AND enrolment_id IS NULL AND roll IS NULL AND version IS NULL)
  OR (action IN ('Section changed','Section deleted') AND enrolment_id IS NULL AND roll IS NULL AND version IS NULL
    AND detail IS NOT NULL)
  OR (action IN ('Placement assigned','Placement changed','Placement removed') AND enrolment_id IS NOT NULL
    AND roll IS NOT NULL AND roll BETWEEN 1 AND 999 AND version IS NOT NULL AND version>0));

-- Choosing a class teacher does not count as using a section. Lessons, registers and marks still block a delete.
ALTER TABLE campus.section_teachers DROP CONSTRAINT section_teachers_school_id_section_id_fkey;
ALTER TABLE campus.section_teachers ADD FOREIGN KEY(school_id,section_id) REFERENCES campus.sections ON DELETE CASCADE;

CREATE POLICY section_update ON campus.sections FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()));
CREATE POLICY section_delete ON campus.sections FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.academic_manager()));
-- Placements of a closed year are history and stay.
CREATE POLICY placement_delete ON campus.placements FOR DELETE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.academic_manager())
  AND EXISTS(SELECT FROM campus.annual_enrolments a
   WHERE (a.school_id,a.id)=(placements.school_id,placements.enrolment_id) AND a.active));

GRANT UPDATE(name,capacity,version),DELETE ON campus.sections TO campus_api;
GRANT DELETE ON campus.placements TO campus_api;
GRANT INSERT(detail) ON campus.academic_events TO campus_api;
