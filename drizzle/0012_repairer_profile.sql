CREATE TYPE "public"."repairer_kind" AS ENUM('private', 'business');--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "enabled" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "kind" "repairer_kind" DEFAULT 'private' NOT NULL;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "company_name" text;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "vat_id" text;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "description" text;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "category_ids" uuid[] DEFAULT '{}'::uuid[] NOT NULL;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "service_radius_km" integer;--> statement-breakpoint
ALTER TABLE "repairer_profile" ADD COLUMN "handover_modes" "handover_mode"[] DEFAULT '{}'::handover_mode[] NOT NULL;