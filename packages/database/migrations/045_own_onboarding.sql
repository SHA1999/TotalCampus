-- A CRM User works only with their own contacts (migration 005). Admission onboarding now follows the
-- same rule, so a colleague's case, its documents, checks and messages stay closed to them.
CREATE POLICY assigned_leads ON campus.onboardings AS RESTRICTIVE TO campus_api
 USING(NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.contacts c
  WHERE (c.school_id,c.lead)=(onboardings.school_id,onboardings.lead_id)));
DO $$ DECLARE t text;
BEGIN
 FOREACH t IN ARRAY ARRAY['onboarding_documents','onboarding_checks','onboarding_messages'] LOOP
  EXECUTE format('CREATE POLICY assigned_leads ON campus.%I AS RESTRICTIVE TO campus_api
   USING(NOT (SELECT campus.own_contacts_only()) OR EXISTS(SELECT FROM campus.onboardings o
    WHERE (o.school_id,o.id)=(%I.school_id,%I.onboarding_id)))',t,t,t);
 END LOOP;
END $$;
