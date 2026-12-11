export const up = (pgm) => {
  // Savings goals (ADR 0003): a goal is its own record; the linked account or debt is one way
  // of tracking it, and the projection is computed from the ledger, never stored.
  //
  // Existing goal-type accounts keep working untouched (their progress bar reads
  // accounts.target_amount as before); the backfill below creates one goal per such account,
  // pointing at it, with the balance at migration time as the starting amount.
  pgm.createTable('goals', {
    id: { type: 'serial', primaryKey: true },
    user_id: {
      type: 'integer',
      notNull: true,
      references: 'users',
      onDelete: 'CASCADE',
    },
    name: { type: 'varchar(100)', notNull: true },
    target_amount: { type: 'numeric(24,12)', notNull: true, default: 0 },
    initial_amount: { type: 'numeric(24,12)', notNull: true, default: 0 },
    currency: { type: 'varchar(10)', notNull: true, default: 'USD' },
    target_date: { type: 'date' },
    // 'manual' | 'account' | 'debt'
    tracking_type: { type: 'varchar(10)', notNull: true, default: 'manual' },
    account_id: {
      type: 'integer',
      references: 'accounts',
      onDelete: 'SET NULL',
    },
    debt_id: { type: 'integer', references: 'debts', onDelete: 'SET NULL' },
    archived_at: { type: 'timestamp' },
    created_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('now()'),
    },
    updated_at: {
      type: 'timestamp',
      notNull: true,
      default: pgm.func('now()'),
    },
  })
  pgm.createIndex('goals', ['user_id', 'archived_at'])
  pgm.sql(
    `ALTER TABLE goals ADD CONSTRAINT goals_tracking_type_check
     CHECK (tracking_type IN ('manual', 'account', 'debt'))`,
  )
  pgm.sql(`
    INSERT INTO goals (user_id, name, target_amount, initial_amount, currency, tracking_type, account_id, created_at)
    SELECT user_id, name, COALESCE(target_amount, 0), COALESCE(balance, 0), currency, 'account', id, created_at
    FROM accounts WHERE type = 'goal'
  `)
}

export const down = (pgm) => {
  pgm.dropIndex('goals', ['user_id', 'archived_at'])
  pgm.sql(`ALTER TABLE goals DROP CONSTRAINT goals_tracking_type_check`)
  pgm.dropTable('goals')
}
