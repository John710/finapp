ALTER TABLE `users` DROP COLUMN `login`, DROP COLUMN `password_hash`, DROP COLUMN `totp_secret`, DROP COLUMN `totp_enabled`, DROP COLUMN `totp_failed_attempts`, DROP COLUMN `totp_locked_until`, DROP COLUMN `totp_last_step`;--> statement-breakpoint
DROP TABLE `refresh_tokens`;
