ALTER TABLE `transactions` ADD COLUMN `operation_kind` varchar(30) NOT NULL DEFAULT 'regular';--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_operation_kind_check` CHECK(operation_kind IN ('regular', 'purchase', 'cash_withdrawal', 'fee', 'interest_charge', 'refund', 'repayment', 'principal_payment', 'interest_payment'));--> statement-breakpoint
ALTER TABLE `transactions` ADD COLUMN `posting_date` date;--> statement-breakpoint
ALTER TABLE `transactions` ADD COLUMN `posting_status` varchar(20) NOT NULL DEFAULT 'posted';--> statement-breakpoint
ALTER TABLE `transactions` ADD CONSTRAINT `transactions_posting_status_check` CHECK(posting_status IN ('posted', 'pending'));--> statement-breakpoint
CREATE TABLE `loan_terms` (
	`id` int AUTO_INCREMENT NOT NULL,
	`debt_id` int NOT NULL,
	`user_id` int NOT NULL,
	`annual_rate_bps` int NOT NULL,
	`term_months` int NOT NULL,
	`payment_type` varchar(20) NOT NULL,
	`start_date` date NOT NULL,
	`first_payment_date` date NOT NULL,
	`contract_payment` decimal(24,12),
	`day_count` varchar(20) NOT NULL DEFAULT 'actual365',
	`rounding` varchar(20) NOT NULL DEFAULT 'half_up',
	`note` text,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `loan_terms_id` PRIMARY KEY(`id`),
	CONSTRAINT `loan_terms_debt_id_key` UNIQUE(`debt_id`),
	CONSTRAINT `loan_terms_rate_check` CHECK(annual_rate_bps >= 0),
	CONSTRAINT `loan_terms_months_check` CHECK(term_months BETWEEN 1 AND 600),
	CONSTRAINT `loan_terms_payment_type_check` CHECK(payment_type IN ('annuity', 'differentiated')),
	CONSTRAINT `loan_terms_dates_check` CHECK(first_payment_date >= start_date),
	CONSTRAINT `loan_terms_contract_payment_check` CHECK(contract_payment IS NULL OR contract_payment >= 0),
	CONSTRAINT `loan_terms_day_count_check` CHECK(day_count IN ('actual365', 'actualActual')),
	CONSTRAINT `loan_terms_rounding_check` CHECK(rounding IN ('half_up', 'down', 'up'))
);--> statement-breakpoint
ALTER TABLE `loan_terms` ADD CONSTRAINT `loan_terms_debt_id_fkey` FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_terms` ADD CONSTRAINT `loan_terms_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `loan_terms_user_id_idx` ON `loan_terms` (`user_id`);--> statement-breakpoint
CREATE TABLE `loan_schedule_rows` (
	`id` int AUTO_INCREMENT NOT NULL,
	`debt_id` int NOT NULL,
	`user_id` int NOT NULL,
	`loan_term_id` int NOT NULL,
	`position` int NOT NULL,
	`due_date` date NOT NULL,
	`amount` decimal(24,12) NOT NULL,
	`principal_part` decimal(24,12) NOT NULL,
	`interest_part` decimal(24,12) NOT NULL,
	`balance_after` decimal(24,12) NOT NULL,
	`created_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	`updated_at` datetime NOT NULL DEFAULT CURRENT_TIMESTAMP,
	CONSTRAINT `loan_schedule_rows_id` PRIMARY KEY(`id`),
	CONSTRAINT `loan_schedule_rows_debt_position_key` UNIQUE(`debt_id`,`position`),
	CONSTRAINT `loan_schedule_rows_position_check` CHECK(position >= 1),
	CONSTRAINT `loan_schedule_rows_amount_check` CHECK(amount >= 0),
	CONSTRAINT `loan_schedule_rows_principal_check` CHECK(principal_part >= 0),
	CONSTRAINT `loan_schedule_rows_interest_check` CHECK(interest_part >= 0),
	CONSTRAINT `loan_schedule_rows_balance_check` CHECK(balance_after >= 0)
);--> statement-breakpoint
ALTER TABLE `loan_schedule_rows` ADD CONSTRAINT `loan_schedule_rows_debt_id_fkey` FOREIGN KEY (`debt_id`) REFERENCES `debts`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_schedule_rows` ADD CONSTRAINT `loan_schedule_rows_user_id_fkey` FOREIGN KEY (`user_id`) REFERENCES `users`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE `loan_schedule_rows` ADD CONSTRAINT `loan_schedule_rows_loan_term_id_fkey` FOREIGN KEY (`loan_term_id`) REFERENCES `loan_terms`(`id`) ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX `loan_schedule_rows_debt_due_idx` ON `loan_schedule_rows` (`debt_id`,`due_date`);--> statement-breakpoint
CREATE INDEX `loan_schedule_rows_user_due_idx` ON `loan_schedule_rows` (`user_id`,`due_date`);
