ALTER TABLE "dispute" ADD COLUMN "stripe_refund_id" text;--> statement-breakpoint
ALTER TABLE "dispute" ADD COLUMN "stripe_transfer_id" text;--> statement-breakpoint
ALTER TABLE "dispute" ADD COLUMN "execution_started_at" timestamp with time zone;--> statement-breakpoint
ALTER TABLE "dispute" ADD COLUMN "execution_error" text;--> statement-breakpoint
ALTER TABLE "dispute" ADD COLUMN "executed_at" timestamp with time zone;