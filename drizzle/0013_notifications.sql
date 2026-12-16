CREATE TYPE "public"."notification_type" AS ENUM('new_quote', 'quote_accepted', 'quote_rejected', 'order_paid', 'order_in_progress', 'order_repaired', 'order_completed', 'order_cancelled', 'order_refunded', 'new_message', 'new_review', 'payout_sent', 'auto_confirm_reminder');--> statement-breakpoint
CREATE TABLE "notification" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"user_id" text NOT NULL,
	"type" "notification_type" NOT NULL,
	"title" text NOT NULL,
	"body" text,
	"href" text NOT NULL,
	"group_key" text,
	"count" integer DEFAULT 1 NOT NULL,
	"read_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "notification" ADD CONSTRAINT "notification_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "notification_user_created_idx" ON "notification" USING btree ("user_id","created_at");--> statement-breakpoint
CREATE UNIQUE INDEX "notification_unread_group_idx" ON "notification" USING btree ("user_id","group_key") WHERE "notification"."read_at" is null and "notification"."group_key" is not null;