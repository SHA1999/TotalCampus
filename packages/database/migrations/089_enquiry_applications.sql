-- A family can start the admission form from the reply to their enquiry. Their case opens before anyone
-- won the lead. The lead is won when the school approves the case.
ALTER TABLE campus.onboardings DROP CONSTRAINT onboardings_origin_check;
ALTER TABLE campus.onboardings ADD CONSTRAINT onboardings_origin_check CHECK(origin IN ('Lead','Desk','Enquiry'));
