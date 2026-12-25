-- The worker looks for work once a second. These triggers tell it at once, when the change commits,
-- so a screen that waits for the next step of a case does not wait for that look.
-- The message names only the kind of work. The worker still finds the records itself, school by school.
CREATE FUNCTION campus.wake_worker() RETURNS trigger LANGUAGE plpgsql SET search_path=pg_catalog AS $$
BEGIN
 PERFORM pg_notify('campus_work',TG_ARGV[0]);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.wake_worker() FROM PUBLIC;

CREATE TRIGGER wake_worker AFTER INSERT ON campus.workflow_events
 FOR EACH STATEMENT EXECUTE FUNCTION campus.wake_worker('workflows');
CREATE TRIGGER wake_worker AFTER INSERT ON campus.workflow_jobs
 FOR EACH ROW WHEN (NEW.status='Queued' AND NEW.run_at<=now()) EXECUTE FUNCTION campus.wake_worker('workflows');
-- Staff retried a failed step, or resumed a paused case.
CREATE TRIGGER wake_worker_again AFTER UPDATE OF status ON campus.workflow_jobs
 FOR EACH ROW WHEN (NEW.status='Queued' AND OLD.status<>'Queued') EXECUTE FUNCTION campus.wake_worker('workflows');
CREATE TRIGGER wake_worker AFTER UPDATE OF status ON campus.workflow_instances
 FOR EACH ROW WHEN (OLD.status='Paused') EXECUTE FUNCTION campus.wake_worker('workflows');

CREATE TRIGGER wake_worker AFTER INSERT ON campus.interactions
 FOR EACH ROW WHEN (NEW.status='Queued') EXECUTE FUNCTION campus.wake_worker('messages');
CREATE TRIGGER wake_worker AFTER INSERT ON campus.lead_messages
 FOR EACH ROW WHEN (NEW.status='Queued') EXECUTE FUNCTION campus.wake_worker('messages');
CREATE TRIGGER wake_worker AFTER INSERT ON campus.notification_events
 FOR EACH STATEMENT EXECUTE FUNCTION campus.wake_worker('messages');
