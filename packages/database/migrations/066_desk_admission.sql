-- Admission at the desk: a family walks in and staff open the case on the spot,
-- and any case can name the class section the student joins.
ALTER TABLE campus.onboardings
 ADD COLUMN origin text NOT NULL DEFAULT 'Lead' CHECK(origin IN ('Lead','Desk')),
 ADD COLUMN section_id uuid,
 ADD CONSTRAINT chosen_section FOREIGN KEY(school_id,section_id) REFERENCES campus.sections;
GRANT INSERT(origin) ON campus.onboardings TO campus_api;
GRANT UPDATE(section_id) ON campus.onboardings TO campus_api;
