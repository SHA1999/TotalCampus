-- The address and contacts a school prints under its name on receipts, report cards and certificates.
CREATE TABLE campus.school_profiles (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  address text NOT NULL DEFAULT '' CHECK(length(address)<=200),
  phone text NOT NULL DEFAULT '' CHECK(length(phone)<=40),
  email text NOT NULL DEFAULT '' CHECK(length(email)<=200),
  website text NOT NULL DEFAULT '' CHECK(length(website)<=100),
  -- The board, such as CBSE, and the number it gave the school.
  board text NOT NULL DEFAULT '' CHECK(length(board)<=60),
  affiliation text NOT NULL DEFAULT '' CHECK(length(affiliation)<=40),
  version integer NOT NULL DEFAULT 1
);
ALTER TABLE campus.school_profiles ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.school_profiles FORCE ROW LEVEL SECURITY;
-- Families print report cards too, so everyone who signs in to the school can read it.
CREATE POLICY profile_read ON campus.school_profiles FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx());
CREATE POLICY profile_insert ON campus.school_profiles FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])));
CREATE POLICY profile_update ON campus.school_profiles FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])))
 WITH CHECK (school_id=campus.school_ctx() AND (SELECT campus.has_role(ARRAY['Admin'])));
GRANT SELECT,INSERT(school_id,address,phone,email,website,board,affiliation),
 UPDATE(address,phone,email,website,board,affiliation,version) ON campus.school_profiles TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE OR DELETE ON campus.school_profiles
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();
