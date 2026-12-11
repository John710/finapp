CREATE TABLE `account` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` text NOT NULL,
	`provider_id` text NOT NULL,
	`user_id` integer NOT NULL,
	`access_token` text,
	`refresh_token` text,
	`id_token` text,
	`access_token_expires_at` integer,
	`refresh_token_expires_at` integer,
	`scope` text,
	`password` text,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `account_user_id_idx` ON `account` (`user_id`);--> statement-breakpoint
CREATE TABLE `session` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`expires_at` integer NOT NULL,
	`token` text NOT NULL,
	`created_at` integer NOT NULL,
	`updated_at` integer NOT NULL,
	`ip_address` text,
	`user_agent` text,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `session_user_id_idx` ON `session` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX `session_token_unique` ON `session` (`token`);--> statement-breakpoint
CREATE TABLE `two_factor` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`secret` text NOT NULL,
	`backup_codes` text NOT NULL,
	`user_id` integer NOT NULL,
	`verified` integer DEFAULT true,
	`failed_verification_count` integer DEFAULT 0,
	`locked_until` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX `two_factor_secret_idx` ON `two_factor` (`secret`);--> statement-breakpoint
CREATE INDEX `two_factor_user_id_idx` ON `two_factor` (`user_id`);--> statement-breakpoint
CREATE TABLE `verification` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`identifier` text NOT NULL,
	`value` text NOT NULL,
	`expires_at` integer NOT NULL,
	`created_at` integer,
	`updated_at` integer
);
--> statement-breakpoint
CREATE INDEX `verification_identifier_idx` ON `verification` (`identifier`);--> statement-breakpoint
PRAGMA foreign_keys=OFF;--> statement-breakpoint
CREATE TABLE `__new_users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`login` text DEFAULT '' NOT NULL,
	`password_hash` text DEFAULT '' NOT NULL,
	`language` text DEFAULT 'ru' NOT NULL,
	`base_currency` text DEFAULT 'USD' NOT NULL,
	`coingecko_api_key` text,
	`name` text DEFAULT '' NOT NULL,
	`email` text DEFAULT '' NOT NULL,
	`email_verified` integer DEFAULT false NOT NULL,
	`image` text,
	`username` text,
	`display_username` text,
	`two_factor_enabled` integer DEFAULT false,
	`created_at` integer DEFAULT (unixepoch()) NOT NULL,
	`updated_at` integer DEFAULT (unixepoch()) NOT NULL,
	`vapid_public_key` text,
	`vapid_private_key` text,
	`vapid_subject` text,
	`shoutrrr_url` text,
	`avatar` text,
	`totp_secret` text,
	`totp_enabled` integer DEFAULT false NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`totp_failed_attempts` integer DEFAULT 0 NOT NULL,
	`totp_locked_until` text,
	`totp_last_step` integer
);
--> statement-breakpoint
INSERT INTO `__new_users`("id", "login", "password_hash", "language", "base_currency", "coingecko_api_key", "name", "email", "email_verified", "image", "username", "display_username", "two_factor_enabled", "created_at", "updated_at", "vapid_public_key", "vapid_private_key", "vapid_subject", "shoutrrr_url", "avatar", "totp_secret", "totp_enabled", "role", "totp_failed_attempts", "totp_locked_until", "totp_last_step") SELECT "id", "login", "password_hash", "language", "base_currency", "coingecko_api_key", "login", 'user' || "id" || '@finapp.invalid', 0, NULL, lower("login"), "login", 0, CAST(strftime('%s', "created_at") AS INTEGER), CAST(strftime('%s', "created_at") AS INTEGER), "vapid_public_key", "vapid_private_key", "vapid_subject", "shoutrrr_url", "avatar", "totp_secret", "totp_enabled", "role", "totp_failed_attempts", "totp_locked_until", "totp_last_step" FROM `users`;--> statement-breakpoint
DROP TABLE `users`;--> statement-breakpoint
ALTER TABLE `__new_users` RENAME TO `users`;--> statement-breakpoint
INSERT INTO `account` (`account_id`, `provider_id`, `user_id`, `password`, `created_at`, `updated_at`) SELECT CAST(`id` AS TEXT), 'credential', `id`, `password_hash`, `created_at`, `updated_at` FROM `users` WHERE `password_hash` IS NOT NULL;--> statement-breakpoint
PRAGMA foreign_keys=ON;--> statement-breakpoint
CREATE UNIQUE INDEX `users_email_unique` ON `users` (`email`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_username_unique` ON `users` (`username`);--> statement-breakpoint
CREATE UNIQUE INDEX `users_login_key` ON `users` (`login`);