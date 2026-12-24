ALTER TABLE "message_image" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "message_image" ADD COLUMN "height" integer;--> statement-breakpoint
ALTER TABLE "request_image" ADD COLUMN "width" integer;--> statement-breakpoint
ALTER TABLE "request_image" ADD COLUMN "height" integer;--> statement-breakpoint
CREATE INDEX "repair_request_open_location_idx" ON "repair_request" USING gist ("location") WHERE "repair_request"."status" = 'open';