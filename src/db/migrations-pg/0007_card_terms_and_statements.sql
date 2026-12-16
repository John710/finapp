CREATE TABLE IF NOT EXISTS "card_terms" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"credit_limit" numeric(24, 12) NOT NULL,
	"grace_days" integer DEFAULT 0 NOT NULL,
	"statement_day" integer,
	"payment_day" integer,
	"min_payment_percent" numeric(24, 12),
	"min_payment_floor" numeric(24, 12),
	"purchase_rate_bps" integer,
	"cash_rate_bps" integer,
	"day_count" varchar(20) DEFAULT 'actual365' NOT NULL,
	"rounding" varchar(20) DEFAULT 'half_up' NOT NULL,
	"payment_priority" varchar(30) DEFAULT 'fees_interest_principal' NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "card_terms_account_id_key" UNIQUE("account_id"),
	CONSTRAINT "card_terms_credit_limit_check" CHECK (credit_limit >= 0),
	CONSTRAINT "card_terms_grace_days_check" CHECK (grace_days BETWEEN 0 AND 365),
	CONSTRAINT "card_terms_statement_day_check" CHECK (statement_day IS NULL OR statement_day BETWEEN 1 AND 28),
	CONSTRAINT "card_terms_payment_day_check" CHECK (payment_day IS NULL OR payment_day BETWEEN 1 AND 28),
	CONSTRAINT "card_terms_min_payment_percent_check" CHECK (min_payment_percent IS NULL OR min_payment_percent BETWEEN 0 AND 100),
	CONSTRAINT "card_terms_min_payment_floor_check" CHECK (min_payment_floor IS NULL OR min_payment_floor >= 0),
	CONSTRAINT "card_terms_purchase_rate_check" CHECK (purchase_rate_bps IS NULL OR purchase_rate_bps >= 0),
	CONSTRAINT "card_terms_cash_rate_check" CHECK (cash_rate_bps IS NULL OR cash_rate_bps >= 0),
	CONSTRAINT "card_terms_day_count_check" CHECK (day_count IN ('actual365', 'actualActual')),
	CONSTRAINT "card_terms_rounding_check" CHECK (rounding IN ('half_up', 'down', 'up')),
	CONSTRAINT "card_terms_payment_priority_check" CHECK (payment_priority IN ('fees_interest_principal', 'interest_principal_fees', 'principal_interest_fees'))
);--> statement-breakpoint
ALTER TABLE "card_terms" ADD CONSTRAINT "card_terms_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_terms" ADD CONSTRAINT "card_terms_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_terms_user_id_idx" ON "card_terms" USING btree ("user_id");--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "card_statements" (
	"id" serial PRIMARY KEY NOT NULL,
	"account_id" integer NOT NULL,
	"user_id" integer NOT NULL,
	"period_start" date NOT NULL,
	"period_end" date NOT NULL,
	"opening_debt" numeric(24, 12) DEFAULT '0' NOT NULL,
	"closing_debt" numeric(24, 12) DEFAULT '0' NOT NULL,
	"interest_charged" numeric(24, 12) DEFAULT '0' NOT NULL,
	"fees_charged" numeric(24, 12) DEFAULT '0' NOT NULL,
	"min_payment" numeric(24, 12),
	"grace_due_amount" numeric(24, 12),
	"due_date" date,
	"source" varchar(20) DEFAULT 'manual' NOT NULL,
	"note" text,
	"created_at" timestamp DEFAULT now() NOT NULL,
	"updated_at" timestamp DEFAULT now() NOT NULL,
	CONSTRAINT "card_statements_account_period_key" UNIQUE("account_id","period_start","period_end"),
	CONSTRAINT "card_statements_period_check" CHECK (period_end >= period_start),
	CONSTRAINT "card_statements_interest_check" CHECK (interest_charged >= 0),
	CONSTRAINT "card_statements_fees_check" CHECK (fees_charged >= 0),
	CONSTRAINT "card_statements_min_payment_check" CHECK (min_payment IS NULL OR min_payment >= 0),
	CONSTRAINT "card_statements_grace_due_check" CHECK (grace_due_amount IS NULL OR grace_due_amount >= 0),
	CONSTRAINT "card_statements_source_check" CHECK (source IN ('manual', 'import'))
);--> statement-breakpoint
ALTER TABLE "card_statements" ADD CONSTRAINT "card_statements_account_id_fkey" FOREIGN KEY ("account_id") REFERENCES "accounts"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
ALTER TABLE "card_statements" ADD CONSTRAINT "card_statements_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE cascade ON UPDATE no action;--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_statements_account_period_idx" ON "card_statements" USING btree ("account_id","period_end");--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "card_statements_user_due_date_idx" ON "card_statements" USING btree ("user_id","due_date");
