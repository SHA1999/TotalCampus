-- One home for all the children of a family. A child's branch is named only when the children of this
-- sign-in study at different branches.
CREATE FUNCTION campus.family_branches() RETURNS TABLE(id uuid, branch text)
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=pg_catalog AS $$
 WITH places AS (
  SELECT c.id,b.id AS place,b.name FROM campus.family_children() c
  JOIN campus.annual_enrolments a ON a.school_id=campus.school_ctx() AND a.id=c."enrolmentId"
  JOIN campus.branches b ON (b.school_id,b.id)=(a.school_id,a.branch_id)
  WHERE c.active
 )
 SELECT p.id,p.name FROM places p WHERE (SELECT count(DISTINCT place) FROM places)>1
$$;
REVOKE ALL ON FUNCTION campus.family_branches() FROM PUBLIC;
GRANT EXECUTE ON FUNCTION campus.family_branches() TO campus_api;

-- One payment can cover the open bills of all children. An admission payment has no bill yet.
DO $$
DECLARE c text;
BEGIN
 FOR c IN SELECT conname FROM pg_constraint WHERE conrelid='campus.payment_orders'::regclass AND contype='c'
   AND pg_get_constraintdef(oid) LIKE '%jsonb_array_length(allocations)%' LOOP
  EXECUTE format('ALTER TABLE campus.payment_orders DROP CONSTRAINT %I',c);
 END LOOP;
END $$;
ALTER TABLE campus.payment_orders ADD CONSTRAINT order_allocations
 CHECK(jsonb_typeof(allocations)='array' AND jsonb_array_length(allocations)<=60
   AND (jsonb_array_length(allocations)>0 OR onboarding_id IS NOT NULL));
