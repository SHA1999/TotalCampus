-- Each school chooses its own payment provider, or none. The keys are not here. They stay in an encrypted
-- file on the server, as the AI and message accounts do.
CREATE TABLE campus.payment_settings (
  school_id text PRIMARY KEY REFERENCES campus.schools,
  -- Null means that families pay at the office. Sandbox is the practice checkout, which moves no money.
  provider text CHECK(provider IN ('Razorpay','Cashfree','Sandbox')),
  actor text NOT NULL, version integer NOT NULL DEFAULT 1,
  FOREIGN KEY(school_id,actor) REFERENCES campus.memberships
);
ALTER TABLE campus.payment_settings ENABLE ROW LEVEL SECURITY;
ALTER TABLE campus.payment_settings FORCE ROW LEVEL SECURITY;
-- Families read it too, because it decides whether they see a pay button.
CREATE POLICY member_read ON campus.payment_settings FOR SELECT TO campus_api
 USING (school_id=campus.school_ctx());
CREATE POLICY admin_insert ON campus.payment_settings FOR INSERT TO campus_api
 WITH CHECK (school_id=campus.school_ctx() AND campus.school_admin() AND actor=campus.user_ctx());
CREATE POLICY admin_update ON campus.payment_settings FOR UPDATE TO campus_api
 USING (school_id=campus.school_ctx() AND campus.school_admin())
 WITH CHECK (school_id=campus.school_ctx() AND campus.school_admin() AND actor=campus.user_ctx());
GRANT SELECT,INSERT(school_id,provider,actor),UPDATE(provider,actor,version) ON campus.payment_settings TO campus_api;
CREATE TRIGGER audit_change AFTER INSERT OR UPDATE ON campus.payment_settings
 FOR EACH ROW EXECUTE FUNCTION campus.audit_change();

ALTER TABLE campus.payment_orders DROP CONSTRAINT payment_orders_gateway_check;
ALTER TABLE campus.payment_orders ADD CONSTRAINT payment_orders_gateway_check
  CHECK(gateway IN ('Razorpay','Cashfree','Sandbox')),
 -- Cashfree opens its payment page with a session that it gives for each order.
 ADD COLUMN gateway_session text CHECK(length(gateway_session) BETWEEN 1 AND 1000);
GRANT INSERT(gateway_session) ON campus.payment_orders TO campus_api;
