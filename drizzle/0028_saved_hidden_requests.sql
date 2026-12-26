CREATE TABLE "hidden_request" (
	"user_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "hidden_request_user_id_request_id_pk" PRIMARY KEY("user_id","request_id")
);
--> statement-breakpoint
CREATE TABLE "saved_request" (
	"user_id" text NOT NULL,
	"request_id" uuid NOT NULL,
	"created_at" timestamp with time zone DEFAULT now() NOT NULL,
	CONSTRAINT "saved_request_user_id_request_id_pk" PRIMARY KEY("user_id","request_id")
);
--> statement-breakpoint
ALTER TABLE "hidden_request" ADD CONSTRAINT "hidden_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "hidden_request" ADD CONSTRAINT "hidden_request_request_id_repair_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."repair_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_request" ADD CONSTRAINT "saved_request_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "saved_request" ADD CONSTRAINT "saved_request_request_id_repair_request_id_fk" FOREIGN KEY ("request_id") REFERENCES "public"."repair_request"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX "hidden_request_request_idx" ON "hidden_request" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "saved_request_request_idx" ON "saved_request" USING btree ("request_id");