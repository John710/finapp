ALTER TABLE "notifications" ADD COLUMN "active_dedupe_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "notification_active_dedupe_unique" ON "notifications" USING btree ("user_id","active_dedupe_key");--> statement-breakpoint
ALTER TABLE "push_subscriptions" DROP CONSTRAINT "push_subscriptions_user_id_endpoint_unique";--> statement-breakpoint
CREATE TABLE "notification_state" (
	"id" serial PRIMARY KEY NOT NULL,
	"state_key" varchar(191) NOT NULL,
	"value_json" text NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX "notification_state_key_unique" ON "notification_state" USING btree ("state_key");
