-- Saved lead list filters, one set per person.
CREATE TABLE campus.saved_views (
 school_id text NOT NULL, id uuid NOT NULL,
 login text NOT NULL,
 page text NOT NULL CHECK(page IN ('Leads','Follow-ups')),
 name text NOT NULL CHECK(length(name) BETWEEN 1 AND 60),
 filters jsonb NOT NULL CHECK(jsonb_typeof(filters)='object'),
 created timestamptz NOT NULL DEFAULT now(),
 PRIMARY KEY(school_id,id),
 FOREIGN KEY(school_id,login) REFERENCES campus.memberships
);
CREATE UNIQUE INDEX saved_view_name ON campus.saved_views(school_id,login,page,lower(name));
ALTER TABLE campus.saved_views ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.saved_views FORCE ROW LEVEL SECURITY;
CREATE POLICY own_views ON campus.saved_views TO campus_api
 USING (school_id=campus.school_ctx() AND login=campus.user_ctx())
 WITH CHECK (school_id=campus.school_ctx() AND login=campus.user_ctx());
GRANT SELECT,INSERT,DELETE ON campus.saved_views TO campus_api;
