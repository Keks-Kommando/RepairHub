CREATE TABLE "user_address" (
	"user_id" text PRIMARY KEY NOT NULL,
	"street" text,
	"house_number" text,
	"plz" text,
	"city" text,
	"shipping_street" text,
	"shipping_house_number" text,
	"shipping_plz" text,
	"shipping_city" text,
	"updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
ALTER TABLE "user_address" ADD CONSTRAINT "user_address_user_id_user_id_fk" FOREIGN KEY ("user_id") REFERENCES "public"."user"("id") ON DELETE cascade ON UPDATE no action;