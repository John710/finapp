CREATE TABLE `accounts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`type` varchar(20) NOT NULL,
	`currency` varchar(10) NOT NULL DEFAULT 'USD',
	`balance` decimal(24,12) NOT NULL DEFAULT '0',
	`color` varchar(7),
	`icon` varchar(50),
	`target_amount` decimal(24,12) DEFAULT '0',
	`is_archived` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`sort_order` int NOT NULL DEFAULT 0,
	`user_id` int NOT NULL,
	CONSTRAINT `accounts_id` PRIMARY KEY(`id`),
	CONSTRAINT `accounts_user_id_name_unique` UNIQUE(`name`,`user_id`)
);
--> statement-breakpoint
CREATE TABLE `categories` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`type` varchar(10) NOT NULL,
	`color` varchar(7),
	`icon` varchar(50),
	`icon_custom` text,
	`parent_id` int,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `categories_id` PRIMARY KEY(`id`),
	CONSTRAINT `categories_name_type_unique` UNIQUE(`name`,`type`),
	CONSTRAINT `categories_type_check` CHECK(type IN ('income', 'expense'))
);
--> statement-breakpoint
CREATE TABLE `currencies` (
	`code` varchar(3) NOT NULL,
	`name` varchar(50) NOT NULL,
	`symbol` varchar(5),
	`is_active` boolean NOT NULL DEFAULT true,
	CONSTRAINT `currencies_code` PRIMARY KEY(`code`)
);
--> statement-breakpoint
CREATE TABLE `exchange_rates` (
	`id` int AUTO_INCREMENT NOT NULL,
	`from_currency` varchar(20) NOT NULL,
	`to_currency` varchar(20) NOT NULL,
	`rate` decimal(30,18) NOT NULL,
	`source` varchar(20) NOT NULL,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `exchange_rates_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `tags` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(50) NOT NULL,
	`color` varchar(7),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `tags_id` PRIMARY KEY(`id`),
	CONSTRAINT `tags_name_unique` UNIQUE(`name`)
);
--> statement-breakpoint
CREATE TABLE `transaction_tags` (
	`transaction_id` int NOT NULL,
	`tag_id` int NOT NULL,
	CONSTRAINT `transaction_tags_pkey` PRIMARY KEY(`tag_id`,`transaction_id`)
);
--> statement-breakpoint
CREATE TABLE `api_tokens` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`name` varchar(100) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`last_used_at` datetime,
	CONSTRAINT `api_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `api_tokens_token_hash_key` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `invites` (
	`id` int AUTO_INCREMENT NOT NULL,
	`code` varchar(64) NOT NULL,
	`role` varchar(16) NOT NULL DEFAULT 'user',
	`created_by` int,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`expires_at` datetime,
	`used_at` datetime,
	`used_by` int,
	CONSTRAINT `invites_id` PRIMARY KEY(`id`),
	CONSTRAINT `invites_code_key` UNIQUE(`code`)
);
--> statement-breakpoint
CREATE TABLE `refresh_tokens` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`token_hash` varchar(255) NOT NULL,
	`expires_at` datetime NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`consumed_at` datetime,
	CONSTRAINT `refresh_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `refresh_tokens_user_id_token_hash_unique_index` UNIQUE(`user_id`,`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `users` (
	`id` int AUTO_INCREMENT NOT NULL,
	`login` varchar(50) NOT NULL,
	`password_hash` varchar(255) NOT NULL,
	`language` varchar(10) NOT NULL DEFAULT 'ru',
	`base_currency` varchar(10) NOT NULL DEFAULT 'USD',
	`coingecko_api_key` varchar(255),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`vapid_public_key` text,
	`vapid_private_key` text,
	`vapid_subject` varchar(255),
	`shoutrrr_url` text,
	`avatar` text,
	`totp_secret` text,
	`totp_enabled` boolean NOT NULL DEFAULT false,
	`role` varchar(10) NOT NULL DEFAULT 'user',
	`totp_failed_attempts` int NOT NULL DEFAULT 0,
	`totp_locked_until` datetime,
	`totp_last_step` bigint,
	CONSTRAINT `users_id` PRIMARY KEY(`id`),
	CONSTRAINT `users_login_key` UNIQUE(`login`)
);
--> statement-breakpoint
CREATE TABLE `budget_tags` (
	`budget_id` int NOT NULL,
	`tag_id` int NOT NULL,
	CONSTRAINT `budget_tags_pk` PRIMARY KEY(`budget_id`,`tag_id`)
);
--> statement-breakpoint
CREATE TABLE `budgets` (
	`id` int AUTO_INCREMENT NOT NULL,
	`category_id` int,
	`amount` decimal(24,12) NOT NULL,
	`currency` varchar(10) NOT NULL DEFAULT 'USD',
	`period` varchar(10) NOT NULL DEFAULT 'month',
	`start_date` date NOT NULL DEFAULT (CURRENT_DATE),
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int NOT NULL,
	CONSTRAINT `budgets_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `debt_installments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`debt_id` int NOT NULL,
	`user_id` int NOT NULL,
	`position` int NOT NULL,
	`due_date` date NOT NULL,
	`amount` decimal(24,12) NOT NULL,
	`status` varchar(10) NOT NULL DEFAULT 'due',
	`paid_on` date,
	`note` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `debt_installments_id` PRIMARY KEY(`id`),
	CONSTRAINT `debt_installments_debt_id_due_date_key` UNIQUE(`debt_id`,`due_date`),
	CONSTRAINT `debt_installments_debt_id_position_key` UNIQUE(`debt_id`,`position`),
	CONSTRAINT `debt_installments_amount_check` CHECK(amount > 0),
	CONSTRAINT `debt_installments_status_check` CHECK(status IN ('due', 'paid', 'skipped'))
);
--> statement-breakpoint
CREATE TABLE `debt_payments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`debt_id` int NOT NULL,
	`amount` decimal(24,12) NOT NULL,
	`currency` varchar(10) NOT NULL DEFAULT 'USD',
	`note` text,
	`account_id` int,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int NOT NULL,
	`created_by` int,
	`installment_id` int,
	CONSTRAINT `debt_payments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `debts` (
	`id` int AUTO_INCREMENT NOT NULL,
	`name` varchar(100) NOT NULL,
	`counterparty` varchar(100) NOT NULL,
	`amount` decimal(24,12) NOT NULL,
	`currency` varchar(10) NOT NULL DEFAULT 'USD',
	`type` varchar(10) NOT NULL,
	`due_date` date,
	`description` text,
	`status` varchar(10) NOT NULL DEFAULT 'active',
	`account_id` int,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int NOT NULL,
	`auto_paid` boolean NOT NULL DEFAULT false,
	CONSTRAINT `debts_id` PRIMARY KEY(`id`),
	CONSTRAINT `debts_type_check` CHECK(type IN ('lend', 'borrow'))
);
--> statement-breakpoint
CREATE TABLE `goals` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`name` varchar(100) NOT NULL,
	`target_amount` decimal(24,12) NOT NULL DEFAULT '0',
	`initial_amount` decimal(24,12) NOT NULL DEFAULT '0',
	`currency` varchar(10) NOT NULL DEFAULT 'USD',
	`target_date` date,
	`tracking_type` varchar(10) NOT NULL DEFAULT 'manual',
	`account_id` int,
	`debt_id` int,
	`archived_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `goals_id` PRIMARY KEY(`id`),
	CONSTRAINT `goals_tracking_type_check` CHECK(tracking_type IN ('manual', 'account', 'debt'))
);
--> statement-breakpoint
CREATE TABLE `import_log` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`format` varchar(10) NOT NULL,
	`filename` varchar(255),
	`account_id` int,
	`rows_total` int NOT NULL DEFAULT 0,
	`rows_created` int NOT NULL DEFAULT 0,
	`rows_duplicate` int NOT NULL DEFAULT 0,
	`rows_skipped` int NOT NULL DEFAULT 0,
	`rows_failed` int NOT NULL DEFAULT 0,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `import_log_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `attachments` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`transaction_id` int NOT NULL,
	`filename` varchar(255) NOT NULL,
	`mime` varchar(100) NOT NULL,
	`size` int NOT NULL,
	`data` blob NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `attachments_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `transactions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`account_id` int NOT NULL,
	`category_id` int,
	`amount` decimal(24,12) NOT NULL,
	`type` varchar(10) NOT NULL,
	`date` date NOT NULL DEFAULT (CURRENT_DATE),
	`note` text,
	`transfer_to_account_id` int,
	`recurring_rule_id` int,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int NOT NULL,
	`transfer_pair_id` int,
	`parent_id` int,
	`is_split` boolean NOT NULL DEFAULT false,
	`created_by` int,
	`original_note` text,
	`dedup_hash` varchar(64),
	CONSTRAINT `transactions_id` PRIMARY KEY(`id`),
	CONSTRAINT `transactions_recurring_occ_uniq` UNIQUE(`recurring_rule_id`,`date`),
	CONSTRAINT `transactions_user_id_dedup_hash_key` UNIQUE(`user_id`,`dedup_hash`),
	CONSTRAINT `transactions_type_check` CHECK(type IN ('income', 'expense', 'transfer'))
);
--> statement-breakpoint
CREATE TABLE `recurring_exceptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rule_id` int NOT NULL,
	`occurrence_date` date NOT NULL,
	`kind` varchar(10) NOT NULL,
	`note` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `recurring_exceptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `recurring_exceptions_rule_id_occurrence_date_unique_index` UNIQUE(`rule_id`,`occurrence_date`),
	CONSTRAINT `recurring_exceptions_kind_check` CHECK((kind) = 'skipped')
);
--> statement-breakpoint
CREATE TABLE `recurring_feed_tokens` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`name` varchar(100) NOT NULL,
	`token_hash` varchar(64) NOT NULL,
	`last_used_at` datetime,
	`revoked_at` datetime,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `recurring_feed_tokens_id` PRIMARY KEY(`id`),
	CONSTRAINT `recurring_feed_tokens_token_hash_key` UNIQUE(`token_hash`)
);
--> statement-breakpoint
CREATE TABLE `recurring_history` (
	`id` int AUTO_INCREMENT NOT NULL,
	`rule_id` int NOT NULL,
	`user_id` int NOT NULL,
	`event_type` varchar(20) NOT NULL,
	`old_value` json,
	`new_value` json,
	`effective_date` date,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `recurring_history_id` PRIMARY KEY(`id`),
	CONSTRAINT `recurring_history_event_type_check` CHECK(event_type IN ('created', 'price_changed', 'schedule_changed', 'currency_changed', 'paused', 'resumed', 'ended', 'skipped', 'paid'))
);
--> statement-breakpoint
CREATE TABLE `recurring_rules` (
	`id` int AUTO_INCREMENT NOT NULL,
	`account_id` int NOT NULL,
	`category_id` int,
	`amount` decimal(24,12) NOT NULL,
	`currency` varchar(10) NOT NULL DEFAULT 'USD',
	`type` varchar(10) NOT NULL,
	`frequency` varchar(20) NOT NULL,
	`next_date` date NOT NULL,
	`note` text,
	`is_active` boolean NOT NULL DEFAULT true,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int NOT NULL,
	`interval_value` int NOT NULL DEFAULT 1,
	`interval_unit` varchar(10) NOT NULL DEFAULT 'month',
	`billing_anchor_day` int,
	`start_date` date,
	`end_date` date,
	`cancellation_date` date,
	`auto_renew` boolean NOT NULL DEFAULT true,
	`payment_limit` int,
	`occurrences_paid` int NOT NULL DEFAULT 0,
	`last_run_date` date,
	`notify_days_before` int DEFAULT 0,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `recurring_rules_id` PRIMARY KEY(`id`),
	CONSTRAINT `recurring_rules_billing_anchor_day_check` CHECK((billing_anchor_day >= 1) AND (billing_anchor_day <= 31)),
	CONSTRAINT `recurring_rules_interval_unit_check` CHECK(interval_unit IN ('day', 'week', 'month', 'year')),
	CONSTRAINT `recurring_rules_interval_value_check` CHECK((interval_value >= 1) AND (interval_value <= 100)),
	CONSTRAINT `recurring_rules_notify_days_before_check` CHECK((notify_days_before >= 0) AND (notify_days_before <= 90)),
	CONSTRAINT `recurring_rules_payment_limit_check` CHECK(payment_limit > 0),
	CONSTRAINT `recurring_rules_type_check` CHECK(type IN ('income', 'expense'))
);
--> statement-breakpoint
CREATE TABLE `notifications` (
	`id` int AUTO_INCREMENT NOT NULL,
	`type` varchar(50) NOT NULL,
	`title` text NOT NULL,
	`message` text NOT NULL,
	`data` json DEFAULT ('{}'),
	`is_read` boolean NOT NULL DEFAULT false,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int,
	CONSTRAINT `notifications_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
CREATE TABLE `push_subscriptions` (
	`id` int AUTO_INCREMENT NOT NULL,
	`endpoint` varchar(191) NOT NULL,
	`p256Dh` text NOT NULL,
	`auth` text NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`user_id` int NOT NULL,
	CONSTRAINT `push_subscriptions_id` PRIMARY KEY(`id`),
	CONSTRAINT `push_subscriptions_user_id_endpoint_unique` UNIQUE(`endpoint`,`user_id`),
	CONSTRAINT `push_subscriptions_endpoint_unique_index` UNIQUE(`endpoint`)
);
--> statement-breakpoint
CREATE TABLE `entity_shares` (
	`id` int AUTO_INCREMENT NOT NULL,
	`entity_type` varchar(20) NOT NULL,
	`entity_id` int NOT NULL,
	`owner_id` int NOT NULL,
	`shared_with` int,
	`permission` varchar(10) NOT NULL DEFAULT 'edit',
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `entity_shares_id` PRIMARY KEY(`id`),
	CONSTRAINT `entity_shares_target_unique` UNIQUE(`entity_type`,`entity_id`,`shared_with`)
);
--> statement-breakpoint
CREATE TABLE `rules` (
	`id` int AUTO_INCREMENT NOT NULL,
	`user_id` int NOT NULL,
	`name` varchar(120) NOT NULL,
	`conditions_op` varchar(3) NOT NULL DEFAULT 'and',
	`conditions` json NOT NULL DEFAULT ('[]'),
	`actions` json NOT NULL DEFAULT ('[]'),
	`priority` int NOT NULL DEFAULT 100,
	`is_active` boolean NOT NULL DEFAULT true,
	`pack_key` varchar(40),
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `rules_id` PRIMARY KEY(`id`)
);
--> statement-breakpoint
ALTER TABLE `accounts` ADD CONSTRAINT `accounts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `categories` ADD CONSTRAINT `categories_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transaction_tags` ADD CONSTRAINT `transaction_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transaction_tags` ADD CONSTRAINT `transaction_tags_transaction_id_fkey` FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `api_tokens` ADD CONSTRAINT `api_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invites` ADD CONSTRAINT `invites_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `invites` ADD CONSTRAINT `invites_used_by_fkey` FOREIGN KEY (`used_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `refresh_tokens` ADD CONSTRAINT `refresh_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `budget_tags` ADD CONSTRAINT `budget_tags_budget_id_fkey` FOREIGN KEY (`budget_id`) REFERENCES `budgets`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `budget_tags` ADD CONSTRAINT `budget_tags_tag_id_fkey` FOREIGN KEY (`tag_id`) REFERENCES `tags`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `budgets` ADD CONSTRAINT `budgets_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `budgets` ADD CONSTRAINT `budgets_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_installments` ADD CONSTRAINT `debt_installments_debt_id_fkey` FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_installments` ADD CONSTRAINT `debt_installments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_debt_id_fkey` FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_installment_id_fkey` FOREIGN KEY (`installment_id`) REFERENCES `debt_installments`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debt_payments` ADD CONSTRAINT `debt_payments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debts` ADD CONSTRAINT `debts_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `debts` ADD CONSTRAINT `debts_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `goals` ADD CONSTRAINT `goals_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `goals` ADD CONSTRAINT `goals_debt_id_fkey` FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `goals` ADD CONSTRAINT `goals_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `import_log` ADD CONSTRAINT `import_log_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `import_log` ADD CONSTRAINT `import_log_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_transaction_id_fkey` FOREIGN KEY (`transaction_id`) REFERENCES `transactions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `attachments` ADD CONSTRAINT `attachments_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_created_by_fkey` FOREIGN KEY (`created_by`) REFERENCES `users`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_parent_id_fkey` FOREIGN KEY (`parent_id`) REFERENCES `transactions`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_recurring_rule_fkey` FOREIGN KEY (`recurring_rule_id`) REFERENCES `recurring_rules`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_transfer_pair_id_fkey` FOREIGN KEY (`transfer_pair_id`) REFERENCES `transactions`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_transfer_to_account_id_fkey` FOREIGN KEY (`transfer_to_account_id`) REFERENCES `accounts`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_exceptions` ADD CONSTRAINT `recurring_exceptions_rule_id_fkey` FOREIGN KEY (`rule_id`) REFERENCES `recurring_rules`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_feed_tokens` ADD CONSTRAINT `recurring_feed_tokens_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_history` ADD CONSTRAINT `recurring_history_rule_id_fkey` FOREIGN KEY (`rule_id`) REFERENCES `recurring_rules`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_history` ADD CONSTRAINT `recurring_history_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_category_id_fkey` FOREIGN KEY (`category_id`) REFERENCES `categories`(`id`) ON DELETE set null ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `recurring_rules` ADD CONSTRAINT `recurring_rules_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `notifications` ADD CONSTRAINT `notifications_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `push_subscriptions` ADD CONSTRAINT `push_subscriptions_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `entity_shares` ADD CONSTRAINT `entity_shares_owner_id_fkey` FOREIGN KEY (`owner_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `entity_shares` ADD CONSTRAINT `entity_shares_shared_with_fkey` FOREIGN KEY (`shared_with`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `rules` ADD CONSTRAINT `rules_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `accounts_type_sort_order_idx` ON `accounts` (`type`,`sort_order`);--> statement-breakpoint
CREATE INDEX `accounts_user_id_idx` ON `accounts` (`user_id`);--> statement-breakpoint
CREATE INDEX `exchange_rates_pair_updated_at_idx` ON `exchange_rates` (`from_currency`,`to_currency`,`updated_at`);--> statement-breakpoint
CREATE INDEX `exchange_rates_updated_at_idx` ON `exchange_rates` (`updated_at`);--> statement-breakpoint
CREATE INDEX `transaction_tags_tag_id_idx` ON `transaction_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `api_tokens_user_id_idx` ON `api_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `invites_code_idx` ON `invites` (`code`);--> statement-breakpoint
CREATE INDEX `refresh_tokens_expires_at_idx` ON `refresh_tokens` (`expires_at`);--> statement-breakpoint
CREATE INDEX `refresh_tokens_user_id_idx` ON `refresh_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `budget_tags_tag_id_idx` ON `budget_tags` (`tag_id`);--> statement-breakpoint
CREATE INDEX `budgets_category_id_idx` ON `budgets` (`category_id`);--> statement-breakpoint
CREATE INDEX `budgets_user_id_idx` ON `budgets` (`user_id`);--> statement-breakpoint
CREATE INDEX `debt_installments_due_date_due_idx` ON `debt_installments` (`due_date`);--> statement-breakpoint
CREATE INDEX `debt_installments_user_id_due_date_idx` ON `debt_installments` (`user_id`,`due_date`);--> statement-breakpoint
CREATE INDEX `debt_payments_debt_id_idx` ON `debt_payments` (`debt_id`);--> statement-breakpoint
CREATE INDEX `debt_payments_user_id_idx` ON `debt_payments` (`user_id`);--> statement-breakpoint
CREATE INDEX `debts_account_id_idx` ON `debts` (`account_id`);--> statement-breakpoint
CREATE INDEX `debts_user_id_idx` ON `debts` (`user_id`);--> statement-breakpoint
CREATE INDEX `debts_user_id_status_due_date_idx` ON `debts` (`user_id`,`status`,`due_date`);--> statement-breakpoint
CREATE INDEX `goals_user_id_archived_at_idx` ON `goals` (`user_id`,`archived_at`);--> statement-breakpoint
CREATE INDEX `import_log_user_id_created_at_idx` ON `import_log` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `attachments_user_id_transaction_id_idx` ON `attachments` (`user_id`,`transaction_id`);--> statement-breakpoint
CREATE INDEX `idx_transactions_user_category` ON `transactions` (`user_id`,`category_id`);--> statement-breakpoint
CREATE INDEX `idx_transactions_user_date` ON `transactions` (`user_id`,`date`);--> statement-breakpoint
CREATE INDEX `transactions_account_id_date_idx` ON `transactions` (`account_id`,`date`);--> statement-breakpoint
CREATE INDEX `transactions_parent_id_idx` ON `transactions` (`parent_id`);--> statement-breakpoint
CREATE INDEX `transactions_transfer_pair_id_idx` ON `transactions` (`transfer_pair_id`);--> statement-breakpoint
CREATE INDEX `transactions_transfer_to_account_id_idx` ON `transactions` (`transfer_to_account_id`);--> statement-breakpoint
CREATE INDEX `transactions_user_id_idx` ON `transactions` (`user_id`);--> statement-breakpoint
CREATE INDEX `recurring_feed_tokens_user_id_idx` ON `recurring_feed_tokens` (`user_id`);--> statement-breakpoint
CREATE INDEX `recurring_history_rule_id_created_at_idx` ON `recurring_history` (`rule_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `recurring_rules_account_id_idx` ON `recurring_rules` (`account_id`);--> statement-breakpoint
CREATE INDEX `recurring_rules_user_id_idx` ON `recurring_rules` (`user_id`);--> statement-breakpoint
CREATE INDEX `recurring_rules_user_id_is_active_next_date_idx` ON `recurring_rules` (`user_id`,`is_active`,`next_date`);--> statement-breakpoint
CREATE INDEX `notifications_created_at_idx` ON `notifications` (`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_is_read_idx` ON `notifications` (`is_read`);--> statement-breakpoint
CREATE INDEX `notifications_user_id_created_at_idx` ON `notifications` (`user_id`,`created_at`);--> statement-breakpoint
CREATE INDEX `notifications_user_id_idx` ON `notifications` (`user_id`);--> statement-breakpoint
CREATE INDEX `notifications_user_id_is_read_idx` ON `notifications` (`user_id`,`is_read`);--> statement-breakpoint
CREATE INDEX `notifications_user_id_type_created_at_idx` ON `notifications` (`user_id`,`type`,`created_at`);--> statement-breakpoint
CREATE INDEX `push_subscriptions_user_id_idx` ON `push_subscriptions` (`user_id`);--> statement-breakpoint
CREATE INDEX `entity_shares_owner_id_idx` ON `entity_shares` (`owner_id`);--> statement-breakpoint
CREATE INDEX `entity_shares_shared_with_idx` ON `entity_shares` (`shared_with`);--> statement-breakpoint
CREATE INDEX `rules_user_id_priority_idx` ON `rules` (`user_id`,`priority`);