import { readFile } from 'node:fs/promises'
import { randomBytes } from 'node:crypto'
import { pool, hash, transaction } from './db.js'
try {
  const role = process.argv[2]
  if (role) {
    if (!['member', 'moderator'].includes(role)) throw Error('Unknown role')
    const voucher = randomBytes(32).toString('base64url')
    await pool.query(
      'INSERT INTO vouchers(digest,institute,moderator) VALUES($1,$2,$3)',
      [hash(voucher), 'community', role === 'moderator'],
    )
    process.stdout.write(voucher + '\n')
  } else {
    await transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(8071)')
      for (const migration of ['001', '002', '003', '004', '005']) {
        await db.query(
          await readFile(
            new URL(`../migrations/${migration}.sql`, import.meta.url),
            'utf8',
          ),
        )
      }
    })
  }
} catch {
  console.error(
    'Database operation failed. Check DATABASE_URL, migration and role.',
  )
  process.exitCode = 1
} finally {
  await pool.end()
}
