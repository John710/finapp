ALTER TABLE `notifications` ADD COLUMN `active_dedupe_key` varchar(191);--> statement-breakpoint
CREATE UNIQUE INDEX `notification_active_dedupe_unique` ON `notifications` (`user_id`,`active_dedupe_key`);--> statement-breakpoint
ALTER TABLE `push_subscriptions` DROP INDEX `push_subscriptions_user_id_endpoint_unique`;--> statement-breakpoint
ALTER TABLE `push_subscriptions` MODIFY `endpoint` varchar(768) NOT NULL;--> statement-breakpoint
ALTER TABLE `attachments` MODIFY `data` mediumblob NOT NULL;--> statement-breakpoint
ALTER TABLE `users` MODIFY `avatar` mediumtext;--> statement-breakpoint
CREATE TABLE `notification_state` (
	`id` int AUTO_INCREMENT NOT NULL,
	`state_key` varchar(191) NOT NULL,
	`value_json` text NOT NULL,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `notification_state_id` PRIMARY KEY(`id`),
	CONSTRAINT `notification_state_key_unique` UNIQUE(`state_key`)
);
