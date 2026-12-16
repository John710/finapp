ALTER TABLE "users" ADD COLUMN "bootstrap_key" text;--> statement-breakpoint
CREATE UNIQUE INDEX "users_bootstrap_unique" ON "users" USING btree ("bootstrap_key");
