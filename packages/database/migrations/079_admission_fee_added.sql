-- The admission fee is worked out when the family sends the form. When the school adds, archives or
-- restores the plan while a case waits for approval, the fee is worked out again. The person who keeps
-- the fee plans may not see admissions, so the database asks for it.
CREATE FUNCTION campus.requote_admissions() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=pg_catalog AS $$
BEGIN
 INSERT INTO campus.workflow_jobs(school_id,instance_id,key,action,args,state,entry)
 SELECT i.school_id,i.id,'plan:'||gen_random_uuid(),'onboarding.requote','{}'::jsonb,i.state,i.entry
  FROM campus.onboardings o
  JOIN campus.enquiries e ON (e.school_id,e.id)=(o.school_id,o.lead_id)
  JOIN campus.workflow_instances i ON (i.school_id,i.subject_id)=(o.school_id,o.id)
  WHERE o.school_id=NEW.school_id AND o.year=NEW.year AND o.grade=NEW.grade
   AND (NEW.branch_id IS NULL OR e.branch_id=NEW.branch_id)
   AND i.state='Review' AND o.fee_quote IS NOT NULL
   AND (o.fee_quote->>'plan' IS NULL OR o.fee_quote->>'planId'=NEW.id::text);
 RETURN NULL;
END $$;
REVOKE ALL ON FUNCTION campus.requote_admissions() FROM PUBLIC;
CREATE TRIGGER requote_admissions AFTER INSERT OR UPDATE OF active ON campus.fee_plans
 FOR EACH ROW WHEN (NEW.name ILIKE '%admission%') EXECUTE FUNCTION campus.requote_admissions();
