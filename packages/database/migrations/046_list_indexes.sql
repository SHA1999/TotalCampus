-- Lists load one page at a time, so each needs an index in the order it is shown.
CREATE INDEX recent_interactions ON campus.interactions(school_id,created DESC);
CREATE INDEX recent_calls ON campus.interactions(school_id,created DESC,id) WHERE channel='Call';
-- Only a few calls ring at any time, and every CRM screen looks for them.
CREATE INDEX live_calls ON campus.interactions(school_id,created DESC)
 WHERE channel='Call' AND status IN ('Incoming','Connected','Ringing');
CREATE INDEX lead_follow_up ON campus.enquiries(school_id,follow_up,id) WHERE follow_up IS NOT NULL AND stage<>'Admitted';
CREATE INDEX lead_stage ON campus.enquiries(school_id,stage,updated DESC,id);
CREATE INDEX contact_name ON campus.contacts(school_id,name,id);
CREATE INDEX task_due ON campus.tasks(school_id,done,due,id);
CREATE INDEX deal_stage ON campus.deals(school_id,stage,due,id);
