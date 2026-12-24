-- Sections are often called by two words, such as Red House, so single spaces and hyphens are allowed.
ALTER TABLE campus.sections DROP CONSTRAINT sections_name_check,
 ADD CONSTRAINT sections_name_check CHECK(length(name)<=12 AND name ~ '^[A-Z0-9]+([ -][A-Z0-9]+)*$');
