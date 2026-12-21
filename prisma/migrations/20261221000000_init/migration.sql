-- CreateSchema
CREATE SCHEMA IF NOT EXISTS "public";

-- CreateEnum
CREATE TYPE "AllocationStatus" AS ENUM ('PENDING', 'ALLOCATED');

-- CreateEnum
CREATE TYPE "SubscriptionStatus" AS ENUM ('PENDING', 'ACTIVE', 'EXPIRED', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentStatus" AS ENUM ('PENDING', 'SUCCESS', 'FAILED');

-- CreateEnum
CREATE TYPE "PaymentEventStatus" AS ENUM ('PROCESSED', 'IGNORED');

-- CreateEnum
CREATE TYPE "NotificationStatus" AS ENUM ('PENDING', 'PROCESSING', 'SENT', 'FAILED');

-- CreateEnum
CREATE TYPE "NotificationChannel" AS ENUM ('EMAIL');

-- CreateTable
CREATE TABLE "service" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "service_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider" (
    "id" SERIAL NOT NULL,
    "name" TEXT NOT NULL,
    "is_active" BOOLEAN NOT NULL DEFAULT true,
    "monthly_quota" INTEGER NOT NULL DEFAULT 10,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "provider_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_service" (
    "provider_id" INTEGER NOT NULL,
    "service_id" INTEGER NOT NULL,

    CONSTRAINT "provider_service_pkey" PRIMARY KEY ("provider_id","service_id")
);

-- CreateTable
CREATE TABLE "allocation_rule" (
    "service_id" INTEGER NOT NULL,
    "provider_id" INTEGER NOT NULL,
    "is_mandatory" BOOLEAN NOT NULL,
    "rotation_order" INTEGER NOT NULL,

    CONSTRAINT "allocation_rule_pkey" PRIMARY KEY ("service_id","provider_id")
);

-- CreateTable
CREATE TABLE "rotation_state" (
    "id" SERIAL NOT NULL,
    "service_id" INTEGER NOT NULL,
    "next_index" INTEGER NOT NULL DEFAULT 0,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "rotation_state_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "enquiry" (
    "id" UUID NOT NULL,
    "customer_name" VARCHAR(100) NOT NULL,
    "mobile_number" VARCHAR(16) NOT NULL,
    "city" VARCHAR(80) NOT NULL,
    "service_id" INTEGER NOT NULL,
    "description" VARCHAR(1000) NOT NULL,
    "allocation_status" "AllocationStatus" NOT NULL DEFAULT 'PENDING',
    "pending_reason" VARCHAR(300),
    "allocated_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "enquiry_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "provider_quota_period" (
    "id" UUID NOT NULL,
    "provider_id" INTEGER NOT NULL,
    "period_start" TIMESTAMPTZ(3) NOT NULL,
    "period_end" TIMESTAMPTZ(3) NOT NULL,
    "quota_limit" INTEGER NOT NULL,
    "used_quota" INTEGER NOT NULL DEFAULT 0,
    "is_current" BOOLEAN NOT NULL DEFAULT true,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "provider_quota_period_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "lead_assignment" (
    "id" UUID NOT NULL,
    "enquiry_id" UUID NOT NULL,
    "provider_id" INTEGER NOT NULL,
    "quota_period_id" UUID NOT NULL,
    "assigned_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "lead_assignment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "subscription" (
    "id" UUID NOT NULL,
    "provider_id" INTEGER NOT NULL,
    "status" "SubscriptionStatus" NOT NULL DEFAULT 'PENDING',
    "starts_at" TIMESTAMPTZ(3),
    "expires_at" TIMESTAMPTZ(3),
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "subscription_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment" (
    "id" UUID NOT NULL,
    "provider_id" INTEGER NOT NULL,
    "subscription_id" UUID NOT NULL,
    "external_payment_id" VARCHAR(100) NOT NULL,
    "amount" INTEGER NOT NULL,
    "currency" VARCHAR(3) NOT NULL,
    "status" "PaymentStatus" NOT NULL DEFAULT 'PENDING',
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "payment_event" (
    "id" UUID NOT NULL,
    "external_event_id" VARCHAR(100) NOT NULL,
    "payment_id" UUID NOT NULL,
    "event_type" VARCHAR(50) NOT NULL,
    "processing_status" "PaymentEventStatus" NOT NULL,
    "outcome" VARCHAR(200) NOT NULL,
    "payload" JSONB NOT NULL,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "processed_at" TIMESTAMPTZ(3),

    CONSTRAINT "payment_event_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "notification" (
    "id" UUID NOT NULL,
    "lead_assignment_id" UUID NOT NULL,
    "channel" "NotificationChannel" NOT NULL DEFAULT 'EMAIL',
    "status" "NotificationStatus" NOT NULL DEFAULT 'PENDING',
    "attempts" INTEGER NOT NULL DEFAULT 0,
    "last_error" VARCHAR(300),
    "next_retry_at" TIMESTAMPTZ(3),
    "claimed_at" TIMESTAMPTZ(3),
    "sent_at" TIMESTAMPTZ(3),
    "simulated_failures" INTEGER NOT NULL DEFAULT 0,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "updated_at" TIMESTAMPTZ(3) NOT NULL,

    CONSTRAINT "notification_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "audit_log" (
    "id" BIGSERIAL NOT NULL,
    "action" VARCHAR(50) NOT NULL,
    "entity_type" VARCHAR(50) NOT NULL,
    "entity_id" VARCHAR(100),
    "details" JSONB,
    "created_at" TIMESTAMPTZ(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,

    CONSTRAINT "audit_log_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "rate_limit" (
    "key" VARCHAR(120) NOT NULL,
    "window_start" TIMESTAMPTZ(3) NOT NULL,
    "count" INTEGER NOT NULL,

    CONSTRAINT "rate_limit_pkey" PRIMARY KEY ("key")
);

-- CreateIndex
CREATE UNIQUE INDEX "service_name_key" ON "service"("name");

-- CreateIndex
CREATE UNIQUE INDEX "provider_name_key" ON "provider"("name");

-- CreateIndex
CREATE INDEX "provider_service_service_id_idx" ON "provider_service"("service_id");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_rule_provider_id_service_id_key" ON "allocation_rule"("provider_id", "service_id");

-- CreateIndex
CREATE UNIQUE INDEX "allocation_rule_service_id_is_mandatory_rotation_order_key" ON "allocation_rule"("service_id", "is_mandatory", "rotation_order");

-- CreateIndex
CREATE UNIQUE INDEX "rotation_state_service_id_key" ON "rotation_state"("service_id");

-- CreateIndex
CREATE INDEX "enquiry_allocation_status_created_at_idx" ON "enquiry"("allocation_status", "created_at");

-- CreateIndex
CREATE INDEX "enquiry_allocated_at_idx" ON "enquiry"("allocated_at");

-- CreateIndex
CREATE INDEX "enquiry_service_id_idx" ON "enquiry"("service_id");

-- CreateIndex
CREATE UNIQUE INDEX "enquiry_mobile_number_service_id_key" ON "enquiry"("mobile_number", "service_id");

-- CreateIndex
CREATE INDEX "provider_quota_period_provider_id_period_start_idx" ON "provider_quota_period"("provider_id", "period_start");

-- CreateIndex
CREATE UNIQUE INDEX "provider_quota_period_id_provider_id_key" ON "provider_quota_period"("id", "provider_id");

-- CreateIndex
CREATE INDEX "lead_assignment_provider_id_assigned_at_idx" ON "lead_assignment"("provider_id", "assigned_at");

-- CreateIndex
CREATE INDEX "lead_assignment_quota_period_id_idx" ON "lead_assignment"("quota_period_id");

-- CreateIndex
CREATE INDEX "lead_assignment_assigned_at_idx" ON "lead_assignment"("assigned_at");

-- CreateIndex
CREATE UNIQUE INDEX "lead_assignment_enquiry_id_provider_id_key" ON "lead_assignment"("enquiry_id", "provider_id");

-- CreateIndex
CREATE INDEX "subscription_provider_id_created_at_idx" ON "subscription"("provider_id", "created_at");

-- CreateIndex
CREATE UNIQUE INDEX "payment_external_payment_id_key" ON "payment"("external_payment_id");

-- CreateIndex
CREATE INDEX "payment_provider_id_created_at_idx" ON "payment"("provider_id", "created_at");

-- CreateIndex
CREATE INDEX "payment_subscription_id_idx" ON "payment"("subscription_id");

-- CreateIndex
CREATE UNIQUE INDEX "payment_event_external_event_id_key" ON "payment_event"("external_event_id");

-- CreateIndex
CREATE INDEX "payment_event_payment_id_idx" ON "payment_event"("payment_id");

-- CreateIndex
CREATE INDEX "payment_event_created_at_idx" ON "payment_event"("created_at");

-- CreateIndex
CREATE INDEX "notification_status_next_retry_at_idx" ON "notification"("status", "next_retry_at");

-- CreateIndex
CREATE UNIQUE INDEX "notification_lead_assignment_id_channel_key" ON "notification"("lead_assignment_id", "channel");

-- CreateIndex
CREATE INDEX "audit_log_created_at_idx" ON "audit_log"("created_at");

-- AddForeignKey
ALTER TABLE "provider_service" ADD CONSTRAINT "provider_service_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_service" ADD CONSTRAINT "provider_service_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule" ADD CONSTRAINT "allocation_rule_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule" ADD CONSTRAINT "allocation_rule_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "allocation_rule" ADD CONSTRAINT "allocation_rule_provider_id_service_id_fkey" FOREIGN KEY ("provider_id", "service_id") REFERENCES "provider_service"("provider_id", "service_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "rotation_state" ADD CONSTRAINT "rotation_state_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "enquiry" ADD CONSTRAINT "enquiry_service_id_fkey" FOREIGN KEY ("service_id") REFERENCES "service"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "provider_quota_period" ADD CONSTRAINT "provider_quota_period_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignment" ADD CONSTRAINT "lead_assignment_enquiry_id_fkey" FOREIGN KEY ("enquiry_id") REFERENCES "enquiry"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignment" ADD CONSTRAINT "lead_assignment_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "lead_assignment" ADD CONSTRAINT "lead_assignment_quota_period_id_provider_id_fkey" FOREIGN KEY ("quota_period_id", "provider_id") REFERENCES "provider_quota_period"("id", "provider_id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "subscription" ADD CONSTRAINT "subscription_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_provider_id_fkey" FOREIGN KEY ("provider_id") REFERENCES "provider"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment" ADD CONSTRAINT "payment_subscription_id_fkey" FOREIGN KEY ("subscription_id") REFERENCES "subscription"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "payment_event" ADD CONSTRAINT "payment_event_payment_id_fkey" FOREIGN KEY ("payment_id") REFERENCES "payment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

-- AddForeignKey
ALTER TABLE "notification" ADD CONSTRAINT "notification_lead_assignment_id_fkey" FOREIGN KEY ("lead_assignment_id") REFERENCES "lead_assignment"("id") ON DELETE RESTRICT ON UPDATE CASCADE;

