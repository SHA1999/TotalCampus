-- The statement triggers of 078 also fired for an insert that added no row. The worker's own pass adds the fee
-- reminders again every time (ON CONFLICT DO NOTHING), so each pass woke the next one and it never rested.
-- A row trigger fires only for a row that was added. Repeats in one transaction are announced once.
DROP TRIGGER wake_worker ON campus.notification_events;
CREATE TRIGGER wake_worker AFTER INSERT ON campus.notification_events
 FOR EACH ROW EXECUTE FUNCTION campus.wake_worker('messages');
DROP TRIGGER wake_worker ON campus.workflow_events;
CREATE TRIGGER wake_worker AFTER INSERT ON campus.workflow_events
 FOR EACH ROW EXECUTE FUNCTION campus.wake_worker('workflows');
