DROP INDEX IF EXISTS `users_login_key`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `login`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `password_hash`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `totp_secret`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `totp_enabled`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `totp_failed_attempts`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `totp_locked_until`;--> statement-breakpoint
ALTER TABLE `users` DROP COLUMN `totp_last_step`;--> statement-breakpoint
DROP TABLE `refresh_tokens`;
