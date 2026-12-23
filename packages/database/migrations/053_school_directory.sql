-- Any number of schools. Each has a code that families type in the phone app, and phones stay
-- signed in for longer than a browser.

ALTER TABLE campus.schools ADD CONSTRAINT schools_id_format CHECK (id ~ '^[a-z][a-z0-9-]{1,29}$');

-- The code only finds the school. A school may keep an old code next to a new one.
-- A school with its own server has no records here, so its row holds the name and address instead.
CREATE TABLE campus.school_directory (
  code text PRIMARY KEY CHECK (code ~ '^[A-Z0-9]{4,10}$'),
  school_id text REFERENCES campus.schools,
  name text CHECK (length(name) BETWEEN 1 AND 120),
  server text CHECK (server ~ '^https://[a-z0-9.-]+(:[0-9]+)?$'),
  created timestamptz NOT NULL DEFAULT now(),
  CHECK (CASE WHEN school_id IS NULL THEN name IS NOT NULL AND server IS NOT NULL
    ELSE name IS NULL AND server IS NULL END)
);
CREATE INDEX school_directory_school ON campus.school_directory (school_id);
-- No policy and no grant: the API reaches it only through the functions below.
ALTER TABLE campus.school_directory ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.school_directory FORCE ROW LEVEL SECURITY;

-- A new school starts with a code made from its ID when that code is valid and free.
CREATE FUNCTION campus.create_school_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE made text := upper(replace(NEW.id,'-',''));
BEGIN
 IF made ~ '^[A-Z0-9]{4,10}$' THEN
  INSERT INTO campus.school_directory(code,school_id) VALUES(made,NEW.id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
REVOKE ALL ON FUNCTION campus.create_school_code() FROM PUBLIC;
CREATE TRIGGER create_school_code AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.create_school_code();
INSERT INTO campus.school_directory(code,school_id)
 SELECT upper(replace(id,'-','')),id FROM campus.schools
 WHERE upper(replace(id,'-','')) ~ '^[A-Z0-9]{4,10}$' ORDER BY id ON CONFLICT DO NOTHING;

-- Both run before anyone has signed in. They answer about one exact code or ID and never list schools.
CREATE FUNCTION campus.find_school(wanted text)
RETURNS TABLE(code text, school text, name text, server text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT d.code, d.school_id, coalesce(s.name,d.name), d.server
 FROM campus.school_directory d LEFT JOIN campus.schools s ON s.id=d.school_id WHERE d.code=wanted
$$;
CREATE FUNCTION campus.school_exists(wanted text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.schools WHERE id=wanted)
$$;
REVOKE ALL ON FUNCTION campus.find_school(text), campus.school_exists(text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.find_school(text), campus.school_exists(text) TO campus_api;

ALTER TABLE campus.sessions DROP CONSTRAINT sessions_method_check;
ALTER TABLE campus.sessions ADD CONSTRAINT sessions_method_check CHECK (method IN
 ('Password','Password and code','Mobile code','Demo','Keycloak','Access token','Phone app'));
