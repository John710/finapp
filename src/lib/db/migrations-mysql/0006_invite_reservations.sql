ALTER TABLE `invites` ADD COLUMN `reservation_token` varchar(64);--> statement-breakpoint
ALTER TABLE `invites` ADD COLUMN `reserved_until` datetime;
