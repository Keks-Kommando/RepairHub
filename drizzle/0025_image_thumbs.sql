ALTER TABLE "listing_image" ADD COLUMN "has_thumb" boolean DEFAULT false NOT NULL;--> statement-breakpoint
ALTER TABLE "request_image" ADD COLUMN "has_thumb" boolean DEFAULT false NOT NULL;