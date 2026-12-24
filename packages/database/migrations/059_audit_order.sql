-- The audit log reads by time. Sign-in events copied from Keycloak are stored after newer entries.
CREATE INDEX audit_by_time ON campus.audit_log (school_id, at DESC, id DESC);
CREATE INDEX audit_people_by_time ON campus.audit_log (school_id, coalesce(actor, subject), at DESC, id DESC);
DROP INDEX campus.audit_recent, campus.audit_people;
