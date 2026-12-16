ALTER TABLE `users` ADD COLUMN `bootstrap_key` varchar(64);--> statement-breakpoint
CREATE UNIQUE INDEX `users_bootstrap_unique` ON `users` (`bootstrap_key`);
