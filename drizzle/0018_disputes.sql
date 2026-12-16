CREATE TYPE "public"."dispute_decision" AS ENUM('full_refund', 'partial_refund', 'split', 'payout');--> statement-breakpoint
CREATE TYPE "public"."dispute_reason" AS ENUM('not_repaired', 'damaged', 'not_returned', 'not_as_agreed', 'other');--> statement-breakpoint
CREATE TYPE "public"."dispute_status" AS ENUM('open', 'resolved');--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'dispute_opened';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'dispute_statement';--> statement-breakpoint
ALTER TYPE "public"."notification_type" ADD VALUE 'dispute_resolved';--> statement-breakpoint
CREATE TABLE "dispute" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"order_id" uuid NOT NULL,
	"opened_by" text,
	"reason" "dispute_reason" NOT NULL,
	"details" text NOT NULL,
	"status" "dispute_status" DEFAULT 'open' NOT NULL,
	"previous_status" "order_status" NOT NULL,
	"decision" "dispute_decision",
	"refund_cents" integer,
	"payout_cents" integer,
	"commission_cents" integer,
	"decision_note" text,
	"decided_by" text,
	"decided_at" timestamp with time zone,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE "dispute_statement" (
	"id" uuid PRIMARY KEY DEFAULT gen_random_uuid() NOT NULL,
	"dispute_id" uuid NOT NULL,
	"author_id" text,
	"author_role" text NOT NULL,
	"body" text NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "dispute" ADD CONSTRAINT "dispute_order_id_order_id_fk" FOREIGN KEY ("order_id") REFERENCES "public"."order"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute" ADD CONSTRAINT "dispute_opened_by_user_id_fk" FOREIGN KEY ("opened_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute" ADD CONSTRAINT "dispute_decided_by_user_id_fk" FOREIGN KEY ("decided_by") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_statement" ADD CONSTRAINT "dispute_statement_dispute_id_dispute_id_fk" FOREIGN KEY ("dispute_id") REFERENCES "public"."dispute"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "dispute_statement" ADD CONSTRAINT "dispute_statement_author_id_user_id_fk" FOREIGN KEY ("author_id") REFERENCES "public"."user"("id") ON DELETE set null ON UPDATE no action;--> statement-breakpoint
CREATE UNIQUE INDEX "dispute_order_idx" ON "dispute" USING btree ("order_id");--> statement-breakpoint
CREATE INDEX "dispute_status_idx" ON "dispute" USING btree ("status","created_at");--> statement-breakpoint
CREATE INDEX "dispute_statement_dispute_idx" ON "dispute_statement" USING btree ("dispute_id","created_at");