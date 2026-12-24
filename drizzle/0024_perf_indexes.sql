CREATE INDEX "notification_unread_idx" ON "notification" USING btree ("user_id") WHERE "notification"."read_at" is null;--> statement-breakpoint
CREATE INDEX "order_request_idx" ON "order" USING btree ("request_id");--> statement-breakpoint
CREATE INDEX "order_status_idx" ON "order" USING btree ("status");--> statement-breakpoint
CREATE INDEX "quote_request_idx" ON "quote" USING btree ("request_id","created_at");--> statement-breakpoint
CREATE INDEX "quote_pending_valid_until_idx" ON "quote" USING btree ("valid_until") WHERE "quote"."status" = 'pending';--> statement-breakpoint
CREATE INDEX "repair_request_open_expires_idx" ON "repair_request" USING btree ("expires_at") WHERE "repair_request"."status" = 'open';