export const up = (pgm) => {
  // Importing a statement is the one place where hundreds of ledger rows appear
  // from outside the app, so two things are remembered about it.
  //
  // 1. `dedup_hash` is the identity of an imported row: account, day, amount,
  //    type and the bank's own description. A unique index per person means a
  //    second import of the same statement writes nothing and says so instead of
  //    doubling the ledger. Rows typed in by hand leave it NULL, and PostgreSQL
  //    allows any number of NULLs in a unique index — two coffees on the same day
  //    stay two rows.
  // 2. `import_log` answers "where did these four hundred rows come from": who,
  //    what file, which format, which account, and how many rows were written,
  //    skipped as duplicates, skipped as empty or failed.
  pgm.addColumn('transactions', {
    dedup_hash: { type: 'varchar(64)' }
  })
  pgm.createIndex('transactions', ['user_id', 'dedup_hash'], {
    name: 'transactions_user_id_dedup_hash_key',
    unique: true
  })

  pgm.createTable('import_log', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'integer', notNull: true, references: 'users', onDelete: 'CASCADE' },
    // 'csv' | 'ofx' | 'qif' | 'camt'
    format: { type: 'varchar(10)', notNull: true },
    filename: { type: 'varchar(255)' },
    // SET NULL: deleting an account must not delete the record of the import.
    account_id: { type: 'integer', references: 'accounts', onDelete: 'SET NULL' },
    rows_total: { type: 'integer', notNull: true, default: 0 },
    rows_created: { type: 'integer', notNull: true, default: 0 },
    rows_duplicate: { type: 'integer', notNull: true, default: 0 },
    rows_skipped: { type: 'integer', notNull: true, default: 0 },
    rows_failed: { type: 'integer', notNull: true, default: 0 },
    created_at: { type: 'timestamp', notNull: true, default: pgm.func('now()') }
  })
  pgm.createIndex('import_log', ['user_id', 'created_at'])
}

export const down = (pgm) => {
  pgm.dropIndex('import_log', ['user_id', 'created_at'])
  pgm.dropTable('import_log')
  pgm.dropIndex('transactions', ['user_id', 'dedup_hash'], { name: 'transactions_user_id_dedup_hash_key' })
  pgm.dropColumn('transactions', 'dedup_hash')
}
