-- The company that runs CampusWeave looks after its schools from here: accounts, plans, invoices and
-- its own team. It is a tenant like a school, with the reserved ID 'platform', so sign-in, sessions,
-- lockout and two-step work as they do for everyone. `pnpm platform setup` creates it.
--
-- What crosses the wall between schools is numbers only. No function here returns a name, phone
-- number, mark or bill of a student, parent or member of staff.

CREATE TABLE campus.platform_operators (
  school_id text NOT NULL DEFAULT 'platform' CHECK (school_id='platform'),
  login text NOT NULL,
  role text NOT NULL CHECK (role IN ('Owner','Manager','Viewer')),
  added timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (school_id, login),
  FOREIGN KEY (school_id, login) REFERENCES campus.memberships
);
ALTER TABLE campus.platform_operators ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.platform_operators FORCE ROW LEVEL SECURITY;

-- The role of whoever is signed in, or nothing. Everything below depends on it.
CREATE FUNCTION campus.platform_role() RETURNS text
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT o.role FROM campus.platform_operators o
 JOIN campus.memberships m ON m.school_id=o.school_id AND m.user_id=o.login AND m.active
 WHERE campus.school_ctx()='platform' AND o.login=campus.user_ctx()
$$;
CREATE FUNCTION campus.platform_manager() RETURNS boolean
LANGUAGE sql STABLE SET search_path=pg_catalog AS
$$ SELECT coalesce(campus.platform_role() IN ('Owner','Manager'),false) $$;

CREATE FUNCTION campus.keep_an_owner() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 PERFORM pg_advisory_xact_lock(hashtext('campus.platform_operators'));
 IF EXISTS(SELECT FROM campus.platform_operators) AND NOT EXISTS(
   SELECT FROM campus.platform_operators o
   JOIN campus.memberships m ON m.school_id=o.school_id AND m.user_id=o.login
   WHERE o.role='Owner' AND m.active) THEN
  RAISE EXCEPTION 'The portal needs an owner' USING ERRCODE='55000';
 END IF;
 RETURN NULL;
END $$;
CREATE CONSTRAINT TRIGGER keep_an_owner AFTER UPDATE OR DELETE ON campus.platform_operators
 DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW EXECUTE FUNCTION campus.keep_an_owner();
CREATE CONSTRAINT TRIGGER keep_an_owner AFTER UPDATE OF active ON campus.memberships
 DEFERRABLE INITIALLY IMMEDIATE FOR EACH ROW WHEN (NEW.school_id='platform')
 EXECUTE FUNCTION campus.keep_an_owner();

CREATE TABLE campus.platform_settings (
  school_id text PRIMARY KEY DEFAULT 'platform' CHECK (school_id='platform') REFERENCES campus.schools,
  company text NOT NULL DEFAULT '' CHECK (length(company) <= 120),
  address text NOT NULL DEFAULT '' CHECK (length(address) <= 300),
  gstin text NOT NULL DEFAULT '' CHECK (gstin ~ '^([0-9]{2}[A-Z]{5}[0-9]{4}[A-Z][0-9A-Z]Z[0-9A-Z])?$'),
  gst integer NOT NULL DEFAULT 18 CHECK (gst BETWEEN 0 AND 28),
  trial_days integer NOT NULL DEFAULT 30 CHECK (trial_days BETWEEN 1 AND 180),
  due_days integer NOT NULL DEFAULT 15 CHECK (due_days BETWEEN 0 AND 90),
  version integer NOT NULL DEFAULT 1
);

-- Prices are in paise a month, before GST.
CREATE TABLE campus.platform_plans (
  id uuid PRIMARY KEY,
  name text NOT NULL CHECK (length(name) BETWEEN 2 AND 40),
  about text NOT NULL DEFAULT '' CHECK (length(about) <= 160),
  base bigint NOT NULL CHECK (base BETWEEN 0 AND 100000000),
  per_student bigint NOT NULL CHECK (per_student BETWEEN 0 AND 1000000),
  student_limit integer CHECK (student_limit BETWEEN 1 AND 100000),
  active boolean NOT NULL DEFAULT true,
  version integer NOT NULL DEFAULT 1
);
CREATE UNIQUE INDEX platform_plan_name ON campus.platform_plans (lower(name));

CREATE TABLE campus.school_accounts (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  status text NOT NULL DEFAULT 'Trial' CHECK (status IN ('Trial','Active','Paused','Closed')),
  -- Why it was paused or closed. Only the company's team reads it.
  reason text NOT NULL DEFAULT '' CHECK (length(reason) <= 300),
  plan_id uuid REFERENCES campus.platform_plans,
  discount integer NOT NULL DEFAULT 0 CHECK (discount BETWEEN 0 AND 100),
  trial_ends date,
  -- The member of the company's team who looks after this school.
  manager_team text NOT NULL DEFAULT 'platform' CHECK (manager_team='platform'),
  manager text,
  contact text NOT NULL DEFAULT '' CHECK (length(contact) <= 120),
  phone text NOT NULL DEFAULT '' CHECK (length(phone) <= 20),
  email text NOT NULL DEFAULT '' CHECK (length(email) <= 200),
  city text NOT NULL DEFAULT '' CHECK (length(city) <= 80),
  note text NOT NULL DEFAULT '' CHECK (length(note) <= 1000),
  joined timestamptz DEFAULT now(),
  version integer NOT NULL DEFAULT 1,
  CHECK (school_id <> 'platform'),
  FOREIGN KEY (manager_team, manager) REFERENCES campus.platform_operators (school_id, login)
);
CREATE FUNCTION campus.open_school_account() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NEW.id <> 'platform' THEN
  INSERT INTO campus.school_accounts(school_id,trial_ends)
  VALUES (NEW.id, current_date + coalesce((SELECT trial_days FROM campus.platform_settings),30));
 END IF;
 RETURN NULL;
END $$;
CREATE TRIGGER open_school_account AFTER INSERT ON campus.schools
 FOR EACH ROW EXECUTE FUNCTION campus.open_school_account();
-- Schools from before the portal keep working. When they joined is not known.
INSERT INTO campus.school_accounts(school_id,status,joined)
 SELECT id,'Active',NULL FROM campus.schools WHERE id<>'platform';

CREATE TABLE campus.platform_invoices (
  id uuid PRIMARY KEY,
  number text NOT NULL UNIQUE,
  school_id text NOT NULL REFERENCES campus.schools,
  -- What was agreed when it was issued, so a later change of plan never rewrites it.
  period date NOT NULL CHECK (extract(day FROM period)=1),
  months integer NOT NULL CHECK (months IN (1,3,6,12)),
  plan text NOT NULL,
  students integer NOT NULL CHECK (students >= 0),
  base bigint NOT NULL,
  per_student bigint NOT NULL,
  discount integer NOT NULL,
  amount bigint NOT NULL CHECK (amount > 0),
  gst integer NOT NULL,
  tax bigint NOT NULL CHECK (tax >= 0),
  issued date NOT NULL,
  due date NOT NULL CHECK (due >= issued),
  status text NOT NULL DEFAULT 'Issued' CHECK (status IN ('Issued','Paid','Cancelled')),
  paid date,
  method text CHECK (method IN ('Bank transfer','UPI','Cheque','Card','Cash')),
  reference text NOT NULL DEFAULT '' CHECK (length(reference) <= 80),
  CHECK ((status='Paid') = (paid IS NOT NULL)),
  CHECK ((status='Paid') = (method IS NOT NULL))
);
CREATE INDEX platform_invoices_recent ON campus.platform_invoices (issued DESC, number DESC);
CREATE INDEX platform_invoices_school ON campus.platform_invoices (school_id, period DESC);

-- What the team did. Nobody receives UPDATE or DELETE.
CREATE TABLE campus.platform_log (
  id bigint GENERATED ALWAYS AS IDENTITY PRIMARY KEY,
  at timestamptz NOT NULL DEFAULT clock_timestamp(),
  actor text NOT NULL,
  school_id text REFERENCES campus.schools,
  action text NOT NULL CHECK (length(action) BETWEEN 1 AND 300)
);
CREATE INDEX platform_log_school ON campus.platform_log (school_id, id DESC);

DO $$
DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['platform_settings','platform_plans','school_accounts','platform_invoices','platform_log'] LOOP
  EXECUTE format('ALTER TABLE campus.%I ENABLE ROW LEVEL SECURITY', t);
  EXECUTE format('ALTER TABLE campus.%I FORCE ROW LEVEL SECURITY', t);
  EXECUTE format('CREATE POLICY team_reads ON campus.%I FOR SELECT TO campus_api
   USING ((SELECT campus.platform_role()) IS NOT NULL)', t);
  EXECUTE format('GRANT SELECT ON campus.%I TO campus_api', t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['platform_plans','platform_invoices'] LOOP
  EXECUTE format('CREATE POLICY manager_adds ON campus.%I FOR INSERT TO campus_api
   WITH CHECK ((SELECT campus.platform_manager()))', t);
 END LOOP;
 FOREACH t IN ARRAY ARRAY['platform_plans','platform_invoices','school_accounts'] LOOP
  EXECUTE format('CREATE POLICY manager_changes ON campus.%I FOR UPDATE TO campus_api
   USING ((SELECT campus.platform_manager())) WITH CHECK ((SELECT campus.platform_manager()))', t);
 END LOOP;
END $$;
CREATE POLICY owner_changes ON campus.platform_settings FOR UPDATE TO campus_api
 USING ((SELECT campus.platform_role())='Owner') WITH CHECK ((SELECT campus.platform_role())='Owner');
CREATE POLICY own_work ON campus.platform_log FOR INSERT TO campus_api
 WITH CHECK (actor=campus.user_ctx() AND (SELECT campus.platform_role()) IS NOT NULL);
GRANT INSERT(actor,school_id,action) ON campus.platform_log TO campus_api;
GRANT UPDATE(company,address,gstin,gst,trial_days,due_days,version) ON campus.platform_settings TO campus_api;
GRANT INSERT(id,name,about,base,per_student,student_limit), UPDATE(name,about,base,per_student,student_limit,active,version)
 ON campus.platform_plans TO campus_api;
GRANT UPDATE(status,reason,plan_id,discount,trial_ends,manager,contact,phone,email,city,note,version)
 ON campus.school_accounts TO campus_api;
GRANT INSERT(id,number,school_id,period,months,plan,students,base,per_student,discount,amount,gst,tax,issued,due),
 UPDATE(status,paid,method,reference) ON campus.platform_invoices TO campus_api;

-- Asked on every request of a school, before anything else.
CREATE FUNCTION campus.school_paused(target text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT EXISTS(SELECT FROM campus.school_accounts
  WHERE school_id=target AND status IN ('Paused','Closed'))
$$;

-- Students who are at the school now, by their latest year. The automation member is not staff.
CREATE FUNCTION campus.platform_usage(target text)
RETURNS TABLE(school text, name text, codes text[], students integer, staff integer, families integer,
 leads integer, branches integer, bytes bigint, active_week integer, active_month integer, seen timestamptz,
 payments text, ai text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.platform_role() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT s.id, s.name,
  coalesce((SELECT array_agg(d.code ORDER BY d.created,d.code) FROM campus.school_directory d WHERE d.school_id=s.id),'{}'),
  coalesce(e.n,0)::int, coalesce(m.staff,0)::int, coalesce(m.families,0)::int, coalesce(q.n,0)::int,
  coalesce(b.n,0)::int, (coalesce(f.n,0)+coalesce(g.n,0))::bigint,
  coalesce(x.week,0)::int, coalesce(x.month,0)::int, x.seen,
  (SELECT p.provider FROM campus.payment_settings p WHERE p.school_id=s.id),
  (SELECT a.provider FROM campus.ai_settings a WHERE a.school_id=s.id)
 FROM campus.schools s
 LEFT JOIN (SELECT l.school_id, count(*) AS n FROM (
   SELECT DISTINCT ON (h.school_id,h.student_id) h.school_id, h.active FROM campus.annual_enrolments h
   ORDER BY h.school_id, h.student_id, h.year DESC) l WHERE l.active GROUP BY 1) e ON e.school_id=s.id
 LEFT JOIN (SELECT k.school_id,
   count(*) FILTER (WHERE p.login IS NULL AND k.user_id<>'automation') AS staff,
   count(*) FILTER (WHERE p.login IS NOT NULL) AS families
   FROM campus.memberships k LEFT JOIN (SELECT DISTINCT o.school_id, o.login FROM campus.portal_logins o) p
    ON p.school_id=k.school_id AND p.login=k.user_id
   WHERE k.active GROUP BY 1) m ON m.school_id=s.id
 LEFT JOIN (SELECT school_id, count(*) AS n FROM campus.enquiries GROUP BY 1) q ON q.school_id=s.id
 LEFT JOIN (SELECT c.school_id, count(*) AS n FROM campus.branches c WHERE c.active GROUP BY 1) b ON b.school_id=s.id
 LEFT JOIN (SELECT v.school_id, sum(v.bytes) AS n FROM campus.media v GROUP BY 1) f ON f.school_id=s.id
 LEFT JOIN (SELECT v.school_id, sum(v.bytes) AS n FROM campus.learning_files v GROUP BY 1) g ON g.school_id=s.id
 LEFT JOIN (SELECT t.school_id, max(t.seen) AS seen,
   count(DISTINCT t.login) FILTER (WHERE t.seen > now()-interval '7 days') AS week,
   count(DISTINCT t.login) FILTER (WHERE t.seen > now()-interval '30 days') AS month
   FROM campus.sessions t GROUP BY 1) x ON x.school_id=s.id
 WHERE s.id<>'platform' AND (target IS NULL OR s.id=target);
END $$;

CREATE FUNCTION campus.platform_names() RETURNS TABLE(school text, name text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT id, name FROM campus.schools WHERE campus.platform_role() IS NOT NULL AND id<>'platform'
$$;

-- New students by month, and people who signed in by day. Every month and day has a row.
CREATE FUNCTION campus.platform_growth(target text, months integer)
RETURNS TABLE(month date, joined integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.platform_role() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT g::date, count(h.id)::int
 FROM generate_series(date_trunc('month',current_date::timestamp)-make_interval(months=>least(months,24)-1),
   current_date::timestamp, interval '1 month') g
 LEFT JOIN campus.annual_enrolments h ON h.previous_id IS NULL AND h.school_id<>'platform'
  AND h.created >= g AND h.created < g+interval '1 month' AND (target IS NULL OR h.school_id=target)
 GROUP BY 1 ORDER BY 1;
END $$;
CREATE FUNCTION campus.platform_signins(target text)
RETURNS TABLE(day date, people integer)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.platform_role() IS NULL THEN RAISE EXCEPTION 'Access denied' USING ERRCODE='42501'; END IF;
 RETURN QUERY
 SELECT g::date, count(DISTINCT (t.school_id,t.login)) FILTER (WHERE t.login IS NOT NULL)::int
 FROM generate_series(current_date::timestamp-interval '29 days', current_date::timestamp, interval '1 day') g
 LEFT JOIN campus.sessions t ON t.created >= g AND t.created < g+interval '1 day' AND t.school_id<>'platform'
  AND (target IS NULL OR t.school_id=target)
 GROUP BY 1 ORDER BY 1;
END $$;

CREATE FUNCTION campus.platform_team()
RETURNS TABLE(login text, name text, role text, active boolean, two_step boolean, seen timestamptz, schools integer)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT o.login, m.display_name, o.role, m.active, m.totp_enabled IS NOT NULL,
  (SELECT max(t.seen) FROM campus.sessions t WHERE t.school_id='platform' AND t.login=o.login),
  (SELECT count(*)::int FROM campus.school_accounts a WHERE a.manager=o.login)
 FROM campus.platform_operators o JOIN campus.memberships m ON (m.school_id,m.user_id)=(o.school_id,o.login)
 WHERE campus.platform_role() IS NOT NULL ORDER BY o.role<>'Owner', o.role<>'Manager', m.display_name
$$;
CREATE FUNCTION campus.save_operator(target text, display text, wanted text, enabled boolean, hashed text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF campus.platform_role() IS DISTINCT FROM 'Owner' OR target='automation' THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 -- The owner is an administrator of this tenant, so that only an owner resets anyone's sign-in.
 INSERT INTO campus.memberships AS m(school_id,user_id,display_name,access_role,profiles,active,password_hash)
 VALUES('platform',target,display,CASE wanted WHEN 'Owner' THEN 'Admin' ELSE 'Viewer' END,
  CASE wanted WHEN 'Owner' THEN ARRAY['Admin'] ELSE ARRAY['Employee'] END,enabled,hashed)
 ON CONFLICT(school_id,user_id) DO UPDATE SET display_name=display,access_role=excluded.access_role,
  profiles=excluded.profiles,active=enabled,password_hash=coalesce(hashed,m.password_hash),revision=m.revision+1;
 INSERT INTO campus.platform_operators AS o(login,role) VALUES(target,wanted)
 ON CONFLICT(school_id,login) DO UPDATE SET role=wanted WHERE o.role<>wanted;
END $$;

-- A new school with its first administrator, as `pnpm school add` makes it.
CREATE FUNCTION campus.add_school(target text, title text, wanted text, person text, hashed text)
RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 IF NOT campus.platform_manager() OR target='platform' THEN
  RAISE EXCEPTION 'Access denied' USING ERRCODE='42501';
 END IF;
 INSERT INTO campus.schools(id,name) VALUES(target,title);
 DELETE FROM campus.school_directory WHERE school_id=target;
 INSERT INTO campus.school_directory(code,school_id) VALUES(wanted,target);
 INSERT INTO campus.courses(school_id,grade,title) SELECT target,g,'Class '||g||' Foundations' FROM generate_series(1,12) g;
 INSERT INTO campus.memberships(school_id,user_id,display_name,password_hash) VALUES(target,'staff-'||target,person,hashed);
END $$;

DO $$
DECLARE f text;
BEGIN
 FOREACH f IN ARRAY ARRAY['keep_an_owner()','open_school_account()','platform_role()','platform_manager()',
  'school_paused(text)','platform_usage(text)','platform_names()','platform_growth(text,integer)','platform_signins(text)',
  'platform_team()','save_operator(text,text,text,boolean,text)','add_school(text,text,text,text,text)'] LOOP
  EXECUTE 'REVOKE ALL ON FUNCTION campus.'||f||' FROM PUBLIC';
  IF f NOT LIKE 'keep%' AND f NOT LIKE 'open%' THEN
   EXECUTE 'GRANT EXECUTE ON FUNCTION campus.'||f||' TO campus_api';
  END IF;
 END LOOP;
END $$;

-- Families and the phone app never find the company's own tenant.
CREATE OR REPLACE FUNCTION campus.school_exists(wanted text) RETURNS boolean
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 SELECT wanted<>'platform' AND EXISTS(SELECT FROM campus.schools WHERE id=wanted)
$$;
CREATE OR REPLACE FUNCTION campus.create_school_code() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE made text := upper(replace(NEW.id,'-',''));
BEGIN
 IF made ~ '^[A-Z0-9]{4,10}$' AND NEW.id<>'platform' THEN
  INSERT INTO campus.school_directory(code,school_id) VALUES(made,NEW.id) ON CONFLICT DO NOTHING;
 END IF;
 RETURN NEW;
END $$;
