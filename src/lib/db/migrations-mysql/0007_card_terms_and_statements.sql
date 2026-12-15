CREATE TABLE `card_terms` (
	`id` int AUTO_INCREMENT NOT NULL,
	`account_id` int NOT NULL,
	`user_id` int NOT NULL,
	`credit_limit` decimal(24,12) NOT NULL,
	`grace_days` int NOT NULL DEFAULT 0,
	`statement_day` int,
	`payment_day` int,
	`min_payment_percent` decimal(24,12),
	`min_payment_floor` decimal(24,12),
	`purchase_rate_bps` int,
	`cash_rate_bps` int,
	`day_count` varchar(20) NOT NULL DEFAULT 'actual365',
	`rounding` varchar(20) NOT NULL DEFAULT 'half_up',
	`payment_priority` varchar(30) NOT NULL DEFAULT 'fees_interest_principal',
	`note` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `card_terms_id` PRIMARY KEY(`id`),
	CONSTRAINT `card_terms_account_id_key` UNIQUE(`account_id`),
	CONSTRAINT `card_terms_credit_limit_check` CHECK(credit_limit >= 0),
	CONSTRAINT `card_terms_grace_days_check` CHECK(grace_days BETWEEN 0 AND 365),
	CONSTRAINT `card_terms_statement_day_check` CHECK(statement_day IS NULL OR statement_day BETWEEN 1 AND 28),
	CONSTRAINT `card_terms_payment_day_check` CHECK(payment_day IS NULL OR payment_day BETWEEN 1 AND 28),
	CONSTRAINT `card_terms_min_payment_percent_check` CHECK(min_payment_percent IS NULL OR min_payment_percent BETWEEN 0 AND 100),
	CONSTRAINT `card_terms_min_payment_floor_check` CHECK(min_payment_floor IS NULL OR min_payment_floor >= 0),
	CONSTRAINT `card_terms_purchase_rate_check` CHECK(purchase_rate_bps IS NULL OR purchase_rate_bps >= 0),
	CONSTRAINT `card_terms_cash_rate_check` CHECK(cash_rate_bps IS NULL OR cash_rate_bps >= 0),
	CONSTRAINT `card_terms_day_count_check` CHECK(day_count IN ('actual365', 'actualActual')),
	CONSTRAINT `card_terms_rounding_check` CHECK(rounding IN ('half_up', 'down', 'up')),
	CONSTRAINT `card_terms_payment_priority_check` CHECK(payment_priority IN ('fees_interest_principal', 'interest_principal_fees', 'principal_interest_fees'))
);--> statement-breakpoint
ALTER TABLE `card_terms` ADD CONSTRAINT `card_terms_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `card_terms` ADD CONSTRAINT `card_terms_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `card_terms_user_id_idx` ON `card_terms` (`user_id`);--> statement-breakpoint
CREATE TABLE `card_statements` (
	`id` int AUTO_INCREMENT NOT NULL,
	`account_id` int NOT NULL,
	`user_id` int NOT NULL,
	`period_start` date NOT NULL,
	`period_end` date NOT NULL,
	`opening_debt` decimal(24,12) NOT NULL DEFAULT '0',
	`closing_debt` decimal(24,12) NOT NULL DEFAULT '0',
	`interest_charged` decimal(24,12) NOT NULL DEFAULT '0',
	`fees_charged` decimal(24,12) NOT NULL DEFAULT '0',
	`min_payment` decimal(24,12),
	`grace_due_amount` decimal(24,12),
	`due_date` date,
	`source` varchar(20) NOT NULL DEFAULT 'manual',
	`note` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `card_statements_id` PRIMARY KEY(`id`),
	CONSTRAINT `card_statements_account_period_key` UNIQUE(`account_id`,`period_start`,`period_end`),
	CONSTRAINT `card_statements_period_check` CHECK(period_end >= period_start),
	CONSTRAINT `card_statements_interest_check` CHECK(interest_charged >= 0),
	CONSTRAINT `card_statements_fees_check` CHECK(fees_charged >= 0),
	CONSTRAINT `card_statements_min_payment_check` CHECK(min_payment IS NULL OR min_payment >= 0),
	CONSTRAINT `card_statements_grace_due_check` CHECK(grace_due_amount IS NULL OR grace_due_amount >= 0),
	CONSTRAINT `card_statements_source_check` CHECK(source IN ('manual', 'import'))
);--> statement-breakpoint
ALTER TABLE `card_statements` ADD CONSTRAINT `card_statements_account_id_fkey` FOREIGN KEY (`account_id`) REFERENCES `accounts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `card_statements` ADD CONSTRAINT `card_statements_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `card_statements_account_period_idx` ON `card_statements` (`account_id`,`period_end`);--> statement-breakpoint
CREATE INDEX `card_statements_user_due_date_idx` ON `card_statements` (`user_id`,`due_date`);
