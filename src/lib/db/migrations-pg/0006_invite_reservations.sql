ALTER TABLE "invites" ADD COLUMN "reservation_token" text;--> statement-breakpoint
ALTER TABLE "invites" ADD COLUMN "reserved_until" timestamp;
