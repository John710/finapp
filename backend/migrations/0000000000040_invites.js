export const up = (pgm) => {
  // Invitations: an account is created either by the first-run setup (when the
  // instance has no user at all) or from a link the administrator hands out.
  // There is no public sign-up, exactly as in HomeHub and Familee.
  //
  // The code is a random token; it is marked used at the moment the account is
  // created, so one link serves one person.
  pgm.createTable('invites', {
    id: { type: 'serial', primaryKey: true },
    code: { type: 'varchar(64)', notNull: true, unique: true },
    role: { type: 'varchar(16)', notNull: true, default: 'user' },
    created_by: { type: 'integer', references: 'users', onDelete: 'SET NULL' },
    created_at: { type: 'timestamp', notNull: true, default: pgm.func('now()') },
    expires_at: { type: 'timestamp' },
    used_at: { type: 'timestamp' },
    used_by: { type: 'integer', references: 'users', onDelete: 'SET NULL' }
  })
  pgm.createIndex('invites', 'code')
}

export const down = (pgm) => {
  pgm.dropTable('invites')
}
