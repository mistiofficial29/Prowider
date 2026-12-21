-- Rules that Prisma's schema language cannot express. These are the last line
-- of defence: they hold even if the application code has a bug.

-- 1. Quotas can never go negative or above the limit.
ALTER TABLE "provider_quota_period"
  ADD CONSTRAINT "quota_used_not_negative" CHECK ("used_quota" >= 0),
  ADD CONSTRAINT "quota_used_within_limit" CHECK ("used_quota" <= "quota_limit"),
  ADD CONSTRAINT "quota_period_order" CHECK ("period_end" > "period_start");

ALTER TABLE "provider" ADD CONSTRAINT "provider_quota_not_negative" CHECK ("monthly_quota" >= 0);
ALTER TABLE "payment" ADD CONSTRAINT "payment_amount_positive" CHECK ("amount" > 0);
ALTER TABLE "rotation_state" ADD CONSTRAINT "rotation_index_not_negative" CHECK ("next_index" >= 0);

-- 2. Only one current quota period, and one active subscription, per provider.
CREATE UNIQUE INDEX "one_current_quota_period_per_provider"
  ON "provider_quota_period" ("provider_id") WHERE "is_current";
CREATE UNIQUE INDEX "one_active_subscription_per_provider"
  ON "subscription" ("provider_id") WHERE "status" = 'ACTIVE';

-- 3. Status and its companion columns must agree.
ALTER TABLE "enquiry" ADD CONSTRAINT "enquiry_status_consistent" CHECK (
  ("allocation_status" = 'ALLOCATED' AND "allocated_at" IS NOT NULL AND "pending_reason" IS NULL)
  OR ("allocation_status" = 'PENDING' AND "allocated_at" IS NULL)
);

-- 4. No partial allocations: at COMMIT an ALLOCATED enquiry has exactly three
--    assignments and a PENDING one has none. The trigger is deferred so the
--    rows can be written in any order inside the transaction.
CREATE FUNCTION "check_enquiry_assignment_count"() RETURNS trigger
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  target_id uuid;
  current_status "AllocationStatus";
  assignment_count integer;
BEGIN
  IF TG_TABLE_NAME = 'enquiry' THEN
    target_id := NEW.id;
  ELSIF TG_OP = 'DELETE' THEN
    target_id := OLD.enquiry_id;
  ELSE
    target_id := NEW.enquiry_id;
  END IF;

  SELECT allocation_status INTO current_status FROM enquiry WHERE id = target_id;
  IF NOT FOUND THEN
    RETURN NULL;
  END IF;

  SELECT count(*) INTO assignment_count FROM lead_assignment WHERE enquiry_id = target_id;

  IF (current_status = 'ALLOCATED' AND assignment_count <> 3)
     OR (current_status = 'PENDING' AND assignment_count <> 0) THEN
    RAISE EXCEPTION 'enquiry % is % with % assignments', target_id, current_status, assignment_count
      USING ERRCODE = 'check_violation';
  END IF;
  RETURN NULL;
END;
$$;

CREATE CONSTRAINT TRIGGER "enquiry_assignment_count"
  AFTER INSERT OR UPDATE ON "enquiry"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "check_enquiry_assignment_count"();

CREATE CONSTRAINT TRIGGER "lead_assignment_count"
  AFTER INSERT OR UPDATE OR DELETE ON "lead_assignment"
  DEFERRABLE INITIALLY DEFERRED
  FOR EACH ROW EXECUTE FUNCTION "check_enquiry_assignment_count"();

-- 5. Supabase publishes the public schema through its Data API. The app only
--    uses a direct PostgreSQL connection as the table owner, so switch on row
--    level security with no policies: the Data API can read and write nothing.
ALTER TABLE "service" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "provider" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "provider_service" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "allocation_rule" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rotation_state" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "enquiry" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "provider_quota_period" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "lead_assignment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "subscription" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "payment_event" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "notification" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "audit_log" ENABLE ROW LEVEL SECURITY;
ALTER TABLE "rate_limit" ENABLE ROW LEVEL SECURITY;
ALTER TABLE IF EXISTS "_prisma_migrations" ENABLE ROW LEVEL SECURITY;
