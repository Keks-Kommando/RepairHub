CREATE TABLE "message_image" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"message_id" uuid NOT NULL,
	"storage_path" text NOT NULL,
	"sort_order" integer DEFAULT 0 NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "message_image_storage_path_unique" UNIQUE("storage_path")
);
--> statement-breakpoint
ALTER TABLE "message_image" ADD CONSTRAINT "message_image_message_id_message_id_fk" FOREIGN KEY ("message_id") REFERENCES "public"."message"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "message_image_message_idx" ON "message_image" USING btree ("message_id");