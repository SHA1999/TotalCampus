ALTER TABLE campus.enquiries ADD COLUMN profile jsonb NOT NULL DEFAULT '{}'::jsonb CHECK (jsonb_typeof(profile)='object');
GRANT UPDATE(profile) ON campus.enquiries TO campus_api;
