import dotenv from 'dotenv'
import { fileURLToPath } from 'node:url'
import { resolve } from 'node:path'
import { z } from 'zod'

export const root = fileURLToPath(new URL('../../', import.meta.url))
dotenv.config({ path: resolve(root, '.env') })
const env = process.env
z.enum(['development', 'production', 'test']).parse(
  env.NODE_ENV ?? 'development',
)
const production = env.NODE_ENV === 'production'
const databaseFiles =
  z.enum(['disk', 'postgres']).parse(env.UPLOAD_STORAGE ?? 'disk') ===
  'postgres'
const allowUnscanned = env.ALLOW_UNSCANNED_UPLOADS === 'true'
const uploadsDisabled = env.DISABLE_UPLOADS === 'true'
const integer = (name, value, max = 100000) =>
  z.coerce
    .number()
    .int()
    .min(1)
    .max(max)
    .parse(env[name] ?? value)
const origins = (
  env.ALLOWED_ORIGINS ??
  'http://localhost:3000,http://127.0.0.1:3000,http://localhost:3001,http://127.0.0.1:3001'
)
  .split(',')
  .map((s) => s.trim())
if (
  origins.some(
    (o) => new URL(o).origin !== o || (production && !o.startsWith('https://')),
  )
)
  throw Error('Invalid origin configuration')
if (
  production &&
  (!env.DATABASE_URL ||
    (!uploadsDisabled &&
      ((!databaseFiles && !env.FILE_ROOT) ||
        (!env.SCAN_COMMAND && !allowUnscanned))))
)
  throw Error(
    'Configure the database and, when uploads are enabled, private storage and a scanner',
  )
export const config = {
  production,
  origins,
  port: integer('PORT', 3001, 65535),
  hops: z.coerce
    .number()
    .int()
    .min(0)
    .max(8)
    .parse(env.TRUST_PROXY_HOPS || 0),
  database:
    env.DATABASE_URL || 'postgres://blur:local-only@127.0.0.1:5432/blur',
  databaseFiles,
  fileBudget: integer('FILE_BUDGET_MB', 128, 10240) * 1048576,
  fileRoot: resolve(root, env.FILE_ROOT || '.blur-files'),
  scanner: env.SCAN_COMMAND,
  maxFile: uploadsDisabled ? 0 : integer('MAX_FILE_MB', 12, 50) * 1048576,
  quota: integer('QUOTA_MB', 60, 1024) * 1048576,
  posts: integer('MESSAGES_PER_MINUTE', 60),
  joins: integer('JOINS_PER_MINUTE', 20),
}
if (config.fileRoot.startsWith(resolve(root, 'client')))
  throw Error('Files must be outside the client directory')
