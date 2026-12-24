CREATE TYPE "public"."request_visibility" AS ENUM('public', 'direct');--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'direct_request';--> statement-breakpoint
ALTER TYPE "public"."report_target" ADD VALUE 'listing';--> statement-breakpoint
CREATE TABLE "listing_image" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"listing_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "listing_image_storage_path_unique" UNIQUE("storage_path")
);
--> statement-breakpoint
CREATE TABLE "service_listing" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"repairer_id" text NOT NULL,
	"category_id" uuid NOT NULL,
	"title" text NOT NULL,
	"description" text NOT NULL,
	"price_from_cents" integer,
	"handover_modes" "handover_mode"[] NOT NULL,
	"is_active" boolean DEFAULT true NOT NULL,
	"hidden_at" timestamp with time zone,
	"search_vector" "tsvector" GENERATED ALWAYS AS (setweight(to_tsvector('german'::regconfig, coalesce("title", '')), 'A') || setweight(to_tsvector('german'::regconfig, coalesce("description", '')), 'B')) STORED,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "service_listing_price_positive" CHECK ("service_listing"."price_from_cents" is null or "service_listing"."price_from_cents" > 0)
);
--> statement-breakpoint
ALTER TABLE "repair_request" ADD COLUMN "visibility" "request_visibility" DEFAULT 'public' NOT NULL;--> statement-breakpoint
ALTER TABLE "repair_request" ADD COLUMN "target_repairer_id" text;--> statement-breakpoint
ALTER TABLE "repair_request" ADD COLUMN "service_listing_id" uuid;--> statement-breakpoint
ALTER TABLE "listing_image" ADD CONSTRAINT "listing_image_listing_id_service_listing_id_fk" FOREIGN KEY ("listing_id") REFERENCES "public"."service_listing"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_listing" ADD CONSTRAINT "service_listing_repairer_id_user_id_fk" FOREIGN KEY ("repairer_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "service_listing" ADD CONSTRAINT "service_listing_category_id_category_id_fk" FOREIGN KEY ("category_id") REFERENCES "public"."category"("id") ON DELETE no action ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "listing_image_listing_idx" ON "listing_image" USING btree ("listing_id","sort_order");--> statement-breakpoint
CREATE INDEX "service_listing_repairer_idx" ON "service_listing" USING btree ("repairer_id");--> statement-breakpoint
CREATE INDEX "service_listing_category_idx" ON "service_listing" USING btree ("category_id");--> statement-breakpoint
CREATE INDEX "service_listing_search_idx" ON "service_listing" USING gin ("search_vector");--> statement-breakpoint
ALTER TABLE "repair_request" ADD CONSTRAINT "repair_request_target_repairer_id_user_id_fk" FOREIGN KEY ("target_repairer_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "repair_request" ADD CONSTRAINT "repair_request_service_listing_id_service_listing_id_fk" FOREIGN KEY ("service_listing_id") REFERENCES "public"."service_listing"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "repair_request_target_repairer_idx" ON "repair_request" USING btree ("target_repairer_id") WHERE "repair_request"."target_repairer_id" is not null;--> statement-breakpoint
ALTER TABLE "repair_request" ADD CONSTRAINT "repair_request_public_has_no_target" CHECK ("repair_request"."visibility" = 'direct' or "repair_request"."target_repairer_id" is null);