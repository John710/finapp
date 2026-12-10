export const up = (pgm) => {
  // Auto-categorization rules: "anything from the supermarket is Food", said once
  // instead of once per imported row.
  //
  // A rule is data, not code: the conditions and the actions are JSON, so a rule
  // can be written in the interface, exported and shipped in a pack. The engine
  // that evaluates them (services/rule-engine.js) is a pure function with no
  // database access; this table is only the storage.
  pgm.createTable('rules', {
    id: { type: 'serial', primaryKey: true },
    user_id: { type: 'integer', notNull: true, references: 'users', onDelete: 'CASCADE' },
    name: { type: 'varchar(120)', notNull: true },
    // 'and' | 'or'
    conditions_op: { type: 'varchar(3)', notNull: true, default: 'and' },
    // [{ field, op, value }]
    conditions: { type: 'jsonb', notNull: true, default: '[]' },
    // [{ op, value }]
    actions: { type: 'jsonb', notNull: true, default: '[]' },
    // Lower runs first; the first rule that sets a category wins.
    priority: { type: 'integer', notNull: true, default: 100 },
    is_active: { type: 'boolean', notNull: true, default: true },
    // The pack this rule came from ("ru", "en"), so the interface can say "installed".
    pack_key: { type: 'varchar(40)' },
    created_at: { type: 'timestamp', notNull: true, default: pgm.func('now()') },
    updated_at: { type: 'timestamp', notNull: true, default: pgm.func('now()') }
  })
  pgm.createIndex('rules', ['user_id', 'priority'])

  // The bank's own text, kept when a rule rewrites the note, so nothing is lost.
  pgm.addColumn('transactions', {
    original_note: { type: 'text' }
  })
}

export const down = (pgm) => {
  pgm.dropColumn('transactions', 'original_note')
  pgm.dropIndex('rules', ['user_id', 'priority'])
  pgm.dropTable('rules')
}
