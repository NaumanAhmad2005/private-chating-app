import pg from 'pg'
import { createHash } from 'node:crypto'
import { config } from './config.js'
export const hash = (value) => createHash('sha256').update(value).digest('hex')
export const log = (event, fields = {}) =>
  console.log(JSON.stringify({ time: new Date(), event, ...fields }))
export const pool = new pg.Pool({
  connectionString: config.database,
  max: 20,
  connectionTimeoutMillis: 5000,
  statement_timeout: 5000,
  idle_in_transaction_session_timeout: 10000,
})
pool.on('error', () => log('database_error'))
export const query = (sql, args) => pool.query(sql, args)
export const row = async (sql, args, db = pool) =>
  (await db.query(sql, args)).rows[0]
export class Fault extends Error {
  constructor(message, status = 400) {
    super(message)
    this.status = status
  }
}
export function check(condition, message = 'Access denied', status = 403) {
  if (!condition) throw new Fault(message, status)
}
export async function transaction(fn) {
  const db = await pool.connect()
  try {
    await db.query('BEGIN')
    const result = await fn(db)
    await db.query('COMMIT')
    return result
  } catch (err) {
    await db.query('ROLLBACK').catch(() => {})
    throw err
  } finally {
    db.release()
  }
}
export async function limit(key, max) {
  const r = await row(
    `INSERT INTO limits VALUES($1,1,now()+interval '1 minute') ON CONFLICT(bucket)
 DO UPDATE SET hits=CASE WHEN limits.expires<now() THEN 1 ELSE limits.hits+1 END,
 expires=CASE WHEN limits.expires<now() THEN excluded.expires ELSE limits.expires END RETURNING hits`,
    [key],
  )
  check(r.hits <= max, 'Too many requests. Try again in a minute.', 429)
}
export const notify = (db, event) =>
  db.query("SELECT pg_notify('blur',$1)", [JSON.stringify(event)])
