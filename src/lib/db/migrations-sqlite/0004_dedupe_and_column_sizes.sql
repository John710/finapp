ALTER TABLE `notifications` ADD COLUMN `active_dedupe_key` text;--> statement-breakpoint
CREATE UNIQUE INDEX `notification_active_dedupe_unique` ON `notifications` (`user_id`,`active_dedupe_key`);--> statement-breakpoint
DROP INDEX `push_subscriptions_user_id_endpoint_unique`;--> statement-breakpoint
CREATE TABLE `notification_state` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`state_key` text NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX `notification_state_key_unique` ON `notification_state` (`state_key`);
