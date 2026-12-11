import { describe, it, expect, vi } from 'vitest'

// services/env.ts parses the environment when it is first imported, so the
// key must be in place before crypto.js (and its env import) is loaded.
vi.hoisted(() => {
  process.env.ENCRYPTION_KEY = 'ab'.repeat(32)
})

const { encrypt, decrypt } = await import('../services/crypto.js')

describe('crypto', () => {
  it('round-trips a value', () => {
    expect(decrypt(encrypt('secret value'))).toBe('secret value')
  })

  it('refuses a truncated GCM auth tag', () => {
    const [iv, tag, data] = encrypt('secret value').split(':')
    // A 4-byte tag would be accepted by GCM unless the tag length is pinned
    expect(decrypt(`${iv}:${tag.slice(0, 8)}:${data}`)).toBeNull()
  })
})
