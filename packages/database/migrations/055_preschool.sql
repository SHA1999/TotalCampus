-- Preschool classes: Playgroup -4, Nursery -3, LKG -2 and UKG -1, followed by Classes 1 to 12.
-- 0 is never a class. The same numbers and names are in packages/contracts/src/classes.ts.
CREATE FUNCTION campus.is_class(grade integer) RETURNS boolean
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog AS $$
 SELECT grade BETWEEN -4 AND 12 AND grade<>0
$$;
CREATE FUNCTION campus.class_title(grade integer) RETURNS text
LANGUAGE sql IMMUTABLE PARALLEL SAFE SET search_path=pg_catalog AS $$
 SELECT CASE WHEN grade<0 THEN (ARRAY['Playgroup','Nursery','LKG','UKG'])[grade+5] ELSE 'Class '||grade END
$$;

ALTER TABLE campus.enquiries DROP CONSTRAINT enquiries_grade_check, ADD CONSTRAINT enquiries_grade_check CHECK(campus.is_class(grade));
ALTER TABLE campus.sections DROP CONSTRAINT sections_grade_check, ADD CONSTRAINT sections_grade_check CHECK(campus.is_class(grade));
ALTER TABLE campus.annual_enrolments DROP CONSTRAINT annual_enrolments_grade_check, ADD CONSTRAINT annual_enrolments_grade_check CHECK(campus.is_class(grade));
ALTER TABLE campus.notices DROP CONSTRAINT notices_grade_check, ADD CONSTRAINT notices_grade_check CHECK(campus.is_class(grade));
ALTER TABLE campus.applications DROP CONSTRAINT applications_grade_check, ADD CONSTRAINT applications_grade_check CHECK(campus.is_class(grade));
ALTER TABLE campus.onboardings DROP CONSTRAINT onboardings_grade_check, ADD CONSTRAINT onboardings_grade_check CHECK(campus.is_class(grade));

ALTER TABLE campus.admission_settings DROP CONSTRAINT admission_settings_grades_check, ADD CONSTRAINT admission_settings_grades_check
 CHECK(grades <@ ARRAY[-4,-3,-2,-1,1,2,3,4,5,6,7,8,9,10,11,12]);
ALTER TABLE campus.document_requirements DROP CONSTRAINT document_requirements_grades_check, ADD CONSTRAINT document_requirements_grades_check
 CHECK(grades <@ ARRAY[-4,-3,-2,-1,1,2,3,4,5,6,7,8,9,10,11,12]);
ALTER TABLE campus.crm_settings DROP CONSTRAINT crm_settings_capture_grades_check, ADD CONSTRAINT crm_settings_capture_grades_check
 CHECK(cardinality(capture_grades)>0 AND capture_grades <@ ARRAY[-4,-3,-2,-1,1,2,3,4,5,6,7,8,9,10,11,12]);

-- A rule for Classes 1 to 12 meant every class, so it now takes preschool leads too.
ALTER TABLE campus.assignment_rules
 DROP CONSTRAINT assignment_rules_grade_from_check, DROP CONSTRAINT assignment_rules_grade_to_check,
 ADD CONSTRAINT assignment_rules_grade_from_check CHECK(campus.is_class(grade_from)),
 ADD CONSTRAINT assignment_rules_grade_to_check CHECK(campus.is_class(grade_to)),
 ALTER COLUMN grade_from SET DEFAULT -4;
UPDATE campus.assignment_rules SET grade_from=-4 WHERE grade_from=1 AND grade_to=12;
CREATE OR REPLACE FUNCTION campus.rule_grade(grade integer, first integer, last integer) RETURNS boolean
LANGUAGE sql IMMUTABLE AS $$
 SELECT CASE WHEN grade IS NULL THEN first=-4 AND last=12 ELSE grade BETWEEN first AND last END
$$;

CREATE OR REPLACE FUNCTION campus.lead_label(target text, lead_id uuid) RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT student||coalesce(' ('||campus.class_title(grade)||')','') FROM campus.enquiries WHERE school_id=target AND id=lead_id
$$;

-- Every school has the preschool classes. Classes 1 to 12 come from the seed or tools/school.mjs.
INSERT INTO campus.courses(school_id,grade,title)
 SELECT id,g,campus.class_title(g)||' Foundations' FROM campus.schools CROSS JOIN generate_series(-4,-1) g;
CREATE FUNCTION campus.default_preschool() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.courses(school_id,grade,title)
  SELECT NEW.id,g,campus.class_title(g)||' Foundations' FROM generate_series(-4,-1) g;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.default_preschool() FROM PUBLIC;
CREATE TRIGGER default_preschool AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.default_preschool();
