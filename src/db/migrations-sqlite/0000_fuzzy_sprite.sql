CREATE TABLE IF NOT EXISTS `accounts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`balance` text DEFAULT '0' NOT NULL,
	`color` text,
	`icon` text,
	`target_amount` text DEFAULT '0',
	`is_archived` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`sort_order` integer DEFAULT 0 NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `accounts_type_sort_order_idx` ON `accounts` (`type`,`sort_order`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `accounts_user_id_idx` ON `accounts` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `accounts_user_id_name_unique` ON `accounts` (`name`,`user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `categories` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`type` text NOT NULL,
	`color` text,
	`icon` text,
	`icon_custom` text,
	`parent_id` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	CONSTRAINT "categories_type_check" CHECK(type IN ('income', 'expense'))
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `categories_name_type_unique` ON `categories` (`name`,`type`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `currencies` (
	`code` text PRIMARY KEY NOT NULL,
	`name` text NOT NULL,
	`symbol` text,
	`is_active` integer DEFAULT true NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `exchange_rates` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`from_currency` text NOT NULL,
	`to_currency` text NOT NULL,
	`rate` text NOT NULL,
	`source` text NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `exchange_rates_pair_updated_at_idx` ON `exchange_rates` (`from_currency`,`to_currency`,`updated_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `exchange_rates_updated_at_idx` ON `exchange_rates` (`updated_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `tags` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`color` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `tags_name_unique` ON `tags` (`name`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `transaction_tags` (
	`transaction_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`tag_id`, `transaction_id`),
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `transaction_tags_tag_id_idx` ON `transaction_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `api_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`last_used_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `api_tokens_user_id_idx` ON `api_tokens` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `api_tokens_token_hash_key` ON `api_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `invites` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`code` text NOT NULL,
	`role` text DEFAULT 'user' NOT NULL,
	`created_by` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`expires_at` text,
	`used_at` text,
	`used_by` integer,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `invites_code_idx` ON `invites` (`code`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `invites_code_key` ON `invites` (`code`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `refresh_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`token_hash` text NOT NULL,
	`expires_at` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`consumed_at` text,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `refresh_tokens_expires_at_idx` ON `refresh_tokens` (`expires_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `refresh_tokens_user_id_idx` ON `refresh_tokens` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `refresh_tokens_user_id_token_hash_unique_index` ON `refresh_tokens` (`user_id`,`token_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `users` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`login` text NOT NULL,
	`password_hash` text NOT NULL,
	`language` text DEFAULT 'ru' NOT NULL,
	`base_currency` text DEFAULT 'USD' NOT NULL,
	`coingecko_api_key` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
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
CREATE UNIQUE INDEX IF NOT EXISTS `users_login_key` ON `users` (`login`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `budget_tags` (
	`budget_id` integer NOT NULL,
	`tag_id` integer NOT NULL,
	PRIMARY KEY(`budget_id`, `tag_id`),
	FOREIGN KEY (`budget_id`) REFERENCES `budgets`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `budget_tags_tag_id_idx` ON `budget_tags` (`tag_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `budgets` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`category_id` integer,
	`amount` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`period` text DEFAULT 'month' NOT NULL,
	`start_date` text DEFAULT CURRENT_DATE NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `budgets_category_id_idx` ON `budgets` (`category_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `budgets_user_id_idx` ON `budgets` (`user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `debt_installments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`debt_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`position` integer NOT NULL,
	`due_date` text NOT NULL,
	`amount` text NOT NULL,
	`status` text DEFAULT 'due' NOT NULL,
	`paid_on` text,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "debt_installments_amount_check" CHECK(amount > 0),
	CONSTRAINT "debt_installments_status_check" CHECK(status IN ('due', 'paid', 'skipped'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debt_installments_due_date_due_idx` ON `debt_installments` (`due_date`) WHERE ((status) = 'due');--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debt_installments_user_id_due_date_idx` ON `debt_installments` (`user_id`,`due_date`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `debt_installments_debt_id_due_date_key` ON `debt_installments` (`debt_id`,`due_date`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `debt_installments_debt_id_position_key` ON `debt_installments` (`debt_id`,`position`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `debt_payments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`debt_id` integer NOT NULL,
	`amount` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`note` text,
	`account_id` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer NOT NULL,
	`created_by` integer,
	`installment_id` integer,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`installment_id`) REFERENCES `debt_installments`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debt_payments_debt_id_idx` ON `debt_payments` (`debt_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debt_payments_user_id_idx` ON `debt_payments` (`user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `debts` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`name` text NOT NULL,
	`counterparty` text NOT NULL,
	`amount` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`type` text NOT NULL,
	`due_date` text,
	`description` text,
	`status` text DEFAULT 'active' NOT NULL,
	`account_id` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer NOT NULL,
	`auto_paid` integer DEFAULT false NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "debts_type_check" CHECK(type IN ('lend', 'borrow'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debts_account_id_idx` ON `debts` (`account_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debts_user_id_idx` ON `debts` (`user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `debts_user_id_status_due_date_idx` ON `debts` (`user_id`,`status`,`due_date`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `goals` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`target_amount` text DEFAULT '0' NOT NULL,
	`initial_amount` text DEFAULT '0' NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`target_date` text,
	`tracking_type` text DEFAULT 'manual' NOT NULL,
	`account_id` integer,
	`debt_id` integer,
	`archived_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "goals_tracking_type_check" CHECK(tracking_type IN ('manual', 'account', 'debt'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `goals_user_id_archived_at_idx` ON `goals` (`user_id`,`archived_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `import_log` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`format` text NOT NULL,
	`filename` text,
	`account_id` integer,
	`rows_total` integer DEFAULT 0 NOT NULL,
	`rows_created` integer DEFAULT 0 NOT NULL,
	`rows_duplicate` integer DEFAULT 0 NOT NULL,
	`rows_skipped` integer DEFAULT 0 NOT NULL,
	`rows_failed` integer DEFAULT 0 NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `import_log_user_id_created_at_idx` ON `import_log` (`user_id`,`created_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `notifications` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`type` text NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`data` text DEFAULT '{}',
	`is_read` integer DEFAULT false NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_created_at_idx` ON `notifications` (`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_is_read_idx` ON `notifications` (`is_read`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_user_id_created_at_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_user_id_idx` ON `notifications` (`user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_user_id_is_read_idx` ON `notifications` (`user_id`,`is_read`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `notifications_user_id_type_created_at_idx` ON `notifications` (`user_id`,`type`,`created_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `push_subscriptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`endpoint` text NOT NULL,
	`p256Dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `push_subscriptions_endpoint_unique_index` ON `push_subscriptions` (`endpoint`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `push_subscriptions_user_id_idx` ON `push_subscriptions` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `push_subscriptions_user_id_endpoint_unique` ON `push_subscriptions` (`endpoint`,`user_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recurring_exceptions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rule_id` integer NOT NULL,
	`occurrence_date` text NOT NULL,
	`kind` text NOT NULL,
	`note` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "recurring_exceptions_kind_check" CHECK((kind) = 'skipped')
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recurring_exceptions_rule_id_occurrence_date_unique_index` ON `recurring_exceptions` (`rule_id`,`occurrence_date`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recurring_feed_tokens` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`token_hash` text NOT NULL,
	`last_used_at` text,
	`revoked_at` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recurring_feed_tokens_user_id_idx` ON `recurring_feed_tokens` (`user_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `recurring_feed_tokens_token_hash_key` ON `recurring_feed_tokens` (`token_hash`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recurring_history` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`rule_id` integer NOT NULL,
	`user_id` integer NOT NULL,
	`event_type` text NOT NULL,
	`old_value` text,
	`new_value` text,
	`effective_date` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "recurring_history_event_type_check" CHECK(event_type IN ('created', 'price_changed', 'schedule_changed', 'currency_changed', 'paused', 'resumed', 'ended', 'skipped', 'paid'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recurring_history_rule_id_created_at_idx` ON `recurring_history` (`rule_id`,`created_at`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `recurring_rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`category_id` integer,
	`amount` text NOT NULL,
	`currency` text DEFAULT 'USD' NOT NULL,
	`type` text NOT NULL,
	`frequency` text NOT NULL,
	`next_date` text NOT NULL,
	`note` text,
	`is_active` integer DEFAULT true NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer NOT NULL,
	`interval_value` integer DEFAULT 1 NOT NULL,
	`interval_unit` text DEFAULT 'month' NOT NULL,
	`billing_anchor_day` integer,
	`start_date` text,
	`end_date` text,
	`cancellation_date` text,
	`auto_renew` integer DEFAULT true NOT NULL,
	`payment_limit` integer,
	`occurrences_paid` integer DEFAULT 0 NOT NULL,
	`last_run_date` text,
	`notify_days_before` integer DEFAULT 0,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "recurring_rules_billing_anchor_day_check" CHECK((billing_anchor_day >= 1) AND (billing_anchor_day <= 31)),
	CONSTRAINT "recurring_rules_interval_unit_check" CHECK(interval_unit IN ('day', 'week', 'month', 'year')),
	CONSTRAINT "recurring_rules_interval_value_check" CHECK((interval_value >= 1) AND (interval_value <= 100)),
	CONSTRAINT "recurring_rules_notify_days_before_check" CHECK((notify_days_before >= 0) AND (notify_days_before <= 90)),
	CONSTRAINT "recurring_rules_payment_limit_check" CHECK(payment_limit > 0),
	CONSTRAINT "recurring_rules_type_check" CHECK(type IN ('income', 'expense'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recurring_rules_account_id_idx` ON `recurring_rules` (`account_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recurring_rules_user_id_idx` ON `recurring_rules` (`user_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `recurring_rules_user_id_is_active_next_date_idx` ON `recurring_rules` (`user_id`,`is_active`,`next_date`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `rules` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`name` text NOT NULL,
	`conditions_op` text DEFAULT 'and' NOT NULL,
	`conditions` text DEFAULT '[]' NOT NULL,
	`actions` text DEFAULT '[]' NOT NULL,
	`priority` integer DEFAULT 100 NOT NULL,
	`is_active` integer DEFAULT true NOT NULL,
	`pack_key` text,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `rules_user_id_priority_idx` ON `rules` (`user_id`,`priority`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `entity_shares` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`entity_type` text NOT NULL,
	`entity_id` integer NOT NULL,
	`owner_id` integer NOT NULL,
	`shared_with` integer,
	`permission` text DEFAULT 'edit' NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`shared_with`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `entity_shares_owner_id_idx` ON `entity_shares` (`owner_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `entity_shares_shared_with_idx` ON `entity_shares` (`shared_with`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `entity_shares_target_unique` ON `entity_shares` (`entity_type`, `entity_id`, COALESCE(shared_with, 0));--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `attachments` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`user_id` integer NOT NULL,
	`transaction_id` integer NOT NULL,
	`filename` text NOT NULL,
	`mime` text NOT NULL,
	`size` integer NOT NULL,
	`data` blob NOT NULL,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `attachments_user_id_transaction_id_idx` ON `attachments` (`user_id`,`transaction_id`);--> statement-breakpoint
CREATE TABLE IF NOT EXISTS `transactions` (
	`id` integer PRIMARY KEY AUTOINCREMENT NOT NULL,
	`account_id` integer NOT NULL,
	`category_id` integer,
	`amount` text NOT NULL,
	`type` text NOT NULL,
	`date` text DEFAULT CURRENT_DATE NOT NULL,
	`note` text,
	`transfer_to_account_id` integer,
	`recurring_rule_id` integer,
	`created_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`updated_at` text DEFAULT CURRENT_TIMESTAMP NOT NULL,
	`user_id` integer NOT NULL,
	`transfer_pair_id` integer,
	`parent_id` integer,
	`is_split` integer DEFAULT false NOT NULL,
	`created_by` integer,
	`original_note` text,
	`dedup_hash` text,
	FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`parent_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE cascade,
	FOREIGN KEY (`recurring_rule_id`) REFERENCES `recurring_rules`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`transfer_pair_id`) REFERENCES `transactions`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`transfer_to_account_id`) REFERENCES `accounts`(`id`) ON UPDATE no action ON DELETE set null,
	FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON UPDATE no action ON DELETE cascade,
	CONSTRAINT "transactions_type_check" CHECK(type IN ('income', 'expense', 'transfer'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_transactions_user_category` ON `transactions` (`user_id`,`category_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `idx_transactions_user_date` ON `transactions` (`user_id`,`date`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `transactions_account_id_date_idx` ON `transactions` (`account_id`,`date`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `transactions_parent_id_idx` ON `transactions` (`parent_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `transactions_recurring_occ_uniq` ON `transactions` (`recurring_rule_id`,`date`) WHERE (recurring_rule_id IS NOT NULL);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `transactions_transfer_pair_id_idx` ON `transactions` (`transfer_pair_id`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `transactions_transfer_to_account_id_idx` ON `transactions` (`transfer_to_account_id`);--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS `transactions_user_id_dedup_hash_key` ON `transactions` (`user_id`,`dedup_hash`);--> statement-breakpoint
CREATE INDEX IF NOT EXISTS `transactions_user_id_idx` ON `transactions` (`user_id`);