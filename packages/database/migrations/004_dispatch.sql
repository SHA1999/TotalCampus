-- Worker may only dispatch a committed message to the current, still-authorised destination.
CREATE FUNCTION campus.claim_delivery() RETURNS SETOF campus.interactions
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item campus.interactions;
BEGIN
 SELECT * INTO item FROM campus.interactions WHERE school_id=campus.school_ctx()
  AND status='Queued' ORDER BY created LIMIT 1 FOR UPDATE SKIP LOCKED;
 IF NOT FOUND THEN RETURN; END IF;
 IF EXISTS (SELECT FROM campus.contacts c JOIN campus.memberships m ON
   m.school_id=c.school_id AND m.user_id=item.actor AND m.active AND m.access_role<>'Viewer'
   WHERE c.school_id=item.school_id AND c.lead=item.lead
    AND CASE WHEN item.channel='Email' THEN c.email ELSE c.phone END=item.destination
    AND (item.channel<>'WhatsApp' OR c.opted)
    AND (item.channel<>'Call' OR item.subject<>'Record' OR c.consent))
 AND NOT EXISTS (SELECT FROM campus.preferences WHERE school_id=item.school_id AND provider=item.provider AND NOT enabled)
 THEN
   UPDATE campus.interactions SET status='Sending' WHERE school_id=item.school_id AND id=item.id;
   RETURN NEXT item;
 ELSE
   UPDATE campus.interactions SET status='Blocked' WHERE school_id=item.school_id AND id=item.id;
 END IF;
END $$;
CREATE FUNCTION campus.finish_delivery(item_id uuid, receipt text) RETURNS void
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
DECLARE item campus.interactions;
BEGIN
 UPDATE campus.interactions SET status=CASE WHEN receipt IS NULL THEN 'Review'
  WHEN channel='Call' THEN 'Dialling' ELSE 'Sent' END, external_id=receipt
  WHERE school_id=campus.school_ctx() AND id=item_id AND status='Sending' RETURNING * INTO item;
 IF NOT FOUND THEN RETURN; END IF;
 IF receipt IS NOT NULL AND item.channel<>'Call' THEN
   UPDATE campus.contacts SET responded=coalesce(responded,now()) WHERE school_id=item.school_id AND lead=item.lead;
 END IF;
 INSERT INTO campus.events(school_id,enquiry_id,actor,action) VALUES(item.school_id,item.lead,item.actor,item.provider||' · '||item.status);
END $$;
REVOKE ALL ON FUNCTION campus.claim_delivery(), campus.finish_delivery(uuid,text) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.claim_delivery(), campus.finish_delivery(uuid,text) TO campus_worker;
CREATE INDEX pending_delivery ON campus.interactions(school_id,created) WHERE status='Queued';
