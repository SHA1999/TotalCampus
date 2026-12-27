-- What the load tests on a real server found. See docs/load-tests.md.

-- The schools with a message to send to an admission family, a new sender or someone who signs in for the
-- first time. The worker asks once in a round for all schools. Looking in each school took a third of a
-- small server, because its three queries took far longer to plan than to find nothing.
-- It may name a school whose message still waits for the sending hours. The full queries decide.
CREATE FUNCTION campus.schools_with_messages() RETURNS TABLE(school text)
LANGUAGE plpgsql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 RETURN QUERY SELECT s.id FROM campus.schools s WHERE
  EXISTS(SELECT FROM campus.lead_messages m WHERE m.school_id=s.id AND m.status='Queued' AND m.send_after<=now())
  OR EXISTS(SELECT FROM campus.lead_messages m WHERE m.school_id=s.id AND m.status='Scheduled' AND m.send_after<=now())
  OR EXISTS(SELECT FROM campus.account_activations a WHERE a.school_id=s.id AND a.send AND a.used IS NULL)
  OR EXISTS(SELECT FROM campus.email_thanks t WHERE t.school_id=s.id AND t.status='Queued' AND t.send_after<=now());
END $$;
REVOKE ALL ON FUNCTION campus.schools_with_messages() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.schools_with_messages() TO campus_worker;
