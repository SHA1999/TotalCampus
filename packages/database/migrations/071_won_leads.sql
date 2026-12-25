-- A won lead has applied, so it no longer waits under New, Contacted or Visit scheduled.
-- From here on Win moves the lead itself. Leads won earlier are corrected without starting messages,
-- sequences or audit entries. A lead without a class can't be Applied and waits for its class.
ALTER TABLE campus.enquiries DISABLE TRIGGER USER;
UPDATE campus.enquiries e SET stage='Applied',version=version+1
 WHERE e.stage IN ('New','Contacted','Visit scheduled') AND e.grade IS NOT NULL
  AND EXISTS(SELECT FROM campus.deals d WHERE (d.school_id,d.lead)=(e.school_id,e.id) AND d.stage='Won');
ALTER TABLE campus.enquiries ENABLE TRIGGER USER;
