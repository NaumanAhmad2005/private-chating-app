import express from 'express'
import helmet from 'helmet'
import { parse } from 'cookie'
import { randomBytes, createPublicKey } from 'node:crypto'
import { createServer } from 'node:http'
import { resolve } from 'node:path'
import { Server } from 'socket.io'
import { z } from 'zod'
import { config, root } from './config.js'
import {
  check,
  Fault,
  log,
  hash,
  pool,
  row,
  limit,
  transaction,
  notify,
} from './db.js'
import { storage, cleanup, download, upload } from './files.js'
import { uuid, state, action, select, roomInfo } from './chat.js'
import { generateUsername } from './utils/usernameGenerator.js'

const app = express(),
  http = createServer({ requestTimeout: 90000, headersTimeout: 15000 }, app)
const io = new Server(http, {
  transports: ['websocket'],
  maxHttpBufferSize: 16384,
  serveClient: false,
  allowRequest: (req, cb) =>
    cb(null, ready && config.origins.includes(req.headers.origin)),
})
let ready = false,
  errors = 0,
  posts = 0,
  queued = 0
const cookie = config.production ? '__Host-blur' : 'blur'
const identify = (headers) =>
  row(
    'SELECT id,alias,moderator,pub,expires,created FROM members WHERE digest=$1 AND expires>now()',
    [hash(parse(headers.cookie || '')[cookie] || '')],
  )
const wrap = (fn) => (req, res, next) =>
  Promise.resolve(fn(req, res, next)).catch(next)
function problem(err) {
  if (err instanceof Fault) return err
  if (err instanceof z.ZodError || err.status === 400)
    return new Fault('Invalid request')
  errors++
  log('operation_failed', {
    code:
      typeof err.code === 'string' && /^[A-Z0-9_]{1,24}$/.test(err.code)
        ? err.code
        : 'internal',
  })
  return new Fault('Service unavailable', 503)
}
app.set('trust proxy', config.hops)
app.use(
  helmet({
    strictTransportSecurity: config.production ? undefined : false,
    contentSecurityPolicy: {
      directives: {
        'upgrade-insecure-requests': config.production ? [] : null,
        'img-src': ["'self'", 'blob:'],
        'connect-src': [
          "'self'",
          ...config.origins.map((o) => o.replace(/^http/, 'ws')),
        ],
      },
    },
  }),
)
app.get('/health', (req, res) => res.json({ ok: true }))
app.get(
  '/ready',
  wrap(async (req, res) => {
    await Promise.all([
      pool.query(
        'SELECT vault, invite_digest FROM public_rooms, room_members LIMIT 0',
      ),
      storage.ready(),
    ])
    res.status(ready ? 200 : 503).json({ ready })
  }),
)
app.use(
  '/api',
  wrap(async (req, res, next) => {
    res.set('Cache-Control', 'private, no-store')
    if (req.headers.origin || req.method !== 'GET')
      check(config.origins.includes(req.headers.origin))
    check(ready && pool.waitingCount < 100, 'Busy', 503)
    req.user = await identify(req.headers)
    if (req.path !== '/session' || !['GET', 'POST'].includes(req.method)) {
      check(req.user, 'Session expired', 401)
      await limit('api' + req.user.id, 240)
    }
    next()
  }),
)
app.get('/api/session', (req, res) =>
  res.json({
    user: req.user,
    roomSalt: app.locals.roomSalt,
    maxFile: config.maxFile,
  }),
)
app.post(
  '/api/session',
  express.json({ limit: '2kb' }),
  wrap(async (req, res) => {
    check(!req.user, 'A session already exists. Reload this page.', 409)
    await limit('join' + hash(req.ip), config.joins)
    const { pub, voucher } = z
      .object({
        pub: z.string().max(256).nullable(),
        voucher: z.string().max(100).optional(),
      })
      .strict()
      .parse(req.body)
    if (pub)
      try {
        check(
          createPublicKey({
            key: Buffer.from(pub, 'base64'),
            type: 'spki',
            format: 'der',
          }).asymmetricKeyDetails?.namedCurve === 'prime256v1',
        )
      } catch {
        throw new Fault('Invalid key')
      }
    const token = randomBytes(32).toString('base64url')
    const u = await transaction(async (db) => {
      // Public entry always creates a regular member. Only a verified grant can elevate privileges.
      const grant = !voucher
        ? { moderator: false }
        : await row(
            'DELETE FROM vouchers WHERE digest=$1 AND institute=$2 AND expires>now() RETURNING moderator',
            [hash(voucher), 'community'],
            db,
          )
      check(grant, 'Invalid or expired access code')
      return row(
        'INSERT INTO members(digest,alias,institute,moderator,pub) VALUES($1,$2,$3,$4,$5) RETURNING id',
        [
          hash(token),
          generateUsername().replaceAll('_', '') +
            randomBytes(2).toString('hex'),
          'community',
          grant.moderator,
          pub || '',
        ],
        db,
      )
    })
    res
      .cookie(cookie, token, {
        httpOnly: true,
        sameSite: 'strict',
        secure: config.production,
        maxAge: 86400000,
      })
      .json(u)
  }),
)
app.delete(
  '/api/session',
  wrap(async (req, res) => {
    await transaction(async (db) => {
      const args = [req.user.id]
      await db.query('UPDATE members SET expires=now() WHERE id=$1', args)
      const peers = await db.query(
        'UPDATE dialogs SET expires=now() WHERE $1 IN(a,b) RETURNING CASE WHEN a=$1 THEN b ELSE a END peer',
        args,
      )
      for (const table of ['messages', 'files'])
        await db.query(
          'UPDATE ' +
            table +
            ' SET expires=now() WHERE room IN(SELECT id::text FROM dialogs WHERE $1 IN(a,b))',
          args,
        )
      await notify(db, {
        type: 'exit',
        sender: req.user.id,
        peers: peers.rows.map((x) => x.peer),
      })
    })
    res.clearCookie(cookie, { secure: config.production, path: '/' }).json({})
  }),
)
app.get(
  '/api/rooms',
  wrap(async (req, res) => res.json(await state(req.user))),
)
app.get(
  '/api/members',
  wrap(async (req, res) => {
    const q = z
      .string()
      .regex(/^[a-z0-9]{0,40}$/i)
      .parse(req.query.q ?? '')
    const page = z.coerce
      .number()
      .int()
      .min(0)
      .max(10000)
      .parse(req.query.page ?? 0)
    res.json(
      (
        await pool.query(
          `SELECT id,alias,present_until>now() online FROM members WHERE id<>$1 AND expires>now() AND alias ILIKE $2
 AND NOT EXISTS(SELECT FROM blocks WHERE (actor=$1 AND target=id) OR (target=$1 AND actor=id))
 ORDER BY online DESC NULLS LAST,alias LIMIT 30 OFFSET $3`,
          [req.user.id, '%' + q + '%', page * 30],
        )
      ).rows,
    )
  }),
)
app.post(
  '/api/block/:id',
  wrap(async (req, res) => {
    const target = uuid.parse(req.params.id)
    check(target !== req.user.id)
    await pool.query(
      'INSERT INTO blocks SELECT $1,id FROM members WHERE id=$2 AND expires>now() ON CONFLICT DO NOTHING',
      [req.user.id, target],
    )
    await notify(pool, { type: 'blocked', sender: req.user.id, target })
    res.json({})
  }),
)
// Redact both private room posts and DMs in the report queue.
app.delete(
  '/api/reports/:id',
  wrap(async (req, res) => {
    check(req.user.moderator)
    const mid = z.coerce
      .number()
      .int()
      .positive()
      .max(2147483647)
      .parse(req.params.id)
    await transaction(async (db) => {
      const m = await row(
        `SELECT m.room FROM messages m JOIN members p ON p.id=m.sender
 WHERE m.id=$1 AND m.expires>now()
 AND (EXISTS(SELECT FROM dialogs WHERE id::text=m.room AND expires>now())
 OR EXISTS(SELECT FROM public_rooms WHERE id=m.room AND invite_digest IS NOT NULL AND expires>now()))
 AND EXISTS(SELECT FROM reports WHERE message=m.id) FOR UPDATE OF m`,
        [mid],
        db,
      )
      check(m)
      await db.query('UPDATE files SET expires=now() WHERE message=$1', [mid])
      await db.query('DELETE FROM messages WHERE id=$1', [mid])
      await notify(db, { type: 'delete', id: mid, room: m.room })
    })
    res.json({})
  }),
)
app.get(
  '/api/reports',
  wrap(async (req, res) => {
    check(req.user.moderator)
    res.json(
      (
        await pool.query(
          `SELECT DISTINCT m.id,m.room,p.alias,m.body,r.reason FROM reports r JOIN messages m ON m.id=r.message JOIN members p ON p.id=m.sender WHERE (m.room='global' OR EXISTS(SELECT FROM public_rooms WHERE id=m.room AND invite_digest IS NULL AND expires>now())) AND m.expires>now()
 UNION SELECT m.id,'private',p.alias,'Private room message',r.reason FROM reports r JOIN messages m ON m.id=r.message JOIN members p ON p.id=m.sender JOIN public_rooms g ON g.id=m.room WHERE g.invite_digest IS NOT NULL AND g.expires>now() AND m.expires>now()
 UNION SELECT m.id,'private',p.alias,'Encrypted message',r.reason FROM reports r JOIN messages m ON m.id=r.message JOIN members p ON p.id=m.sender JOIN dialogs d ON d.id::text=m.room WHERE m.expires>now() LIMIT 100`,
        )
      ).rows,
    )
  }),
)
app.post('/api/files', wrap(upload))
app.get('/api/files/:id', wrap(download))
app.use(express.static(resolve(root, 'client/build')))
app.use((err, req, res, next) => {
  const e = problem(err)
  if (!res.headersSent) res.status(e.status).json({ error: e.message })
  else res.destroy()
})

const sockets = () => io.of('/').sockets.values()
io.use(async (s, next) => {
  try {
    const u = await identify(s.handshake.headers)
    check(u && u.id === s.handshake.auth.id, 'Session expired', 401)
    await limit('socket' + u.id, 40)
    s.data = u

    next()
  } catch (err) {
    next(new Error(problem(err).message))
  }
})
io.on('connection', (s) => {
  const u = s.data
  const expiry = setTimeout(
    () => s.disconnect(true),
    Math.max(0, u.expires - Date.now()),
  )
  s.on('disconnect', () => clearTimeout(expiry))
  pool
    .query(
      "UPDATE members SET present_until=now()+interval '45 seconds' WHERE id=$1",
      [u.id],
    )
    .catch(problem)
  let busy = 0
  s.onAny(async (type, data, ack) => {
    if (typeof ack !== 'function') return
    if (busy >= 6 || pool.waitingCount > 100)
      return ack({ error: 'Busy. Retry shortly.' })
    busy++
    try {
      check(data && typeof data === 'object' && s.connected)
      await limit('events' + u.id, 600)
      check(
        (await identify(s.handshake.headers))?.id === u.id,
        'Session expired',
        401,
      )
      const result = await action(u, type, data)
      if (type === 'send') posts++
      ack({ result })
    } catch (err) {
      ack({ error: problem(err).message })
    } finally {
      busy--
    }
  })
})
async function broadcast(event) {
  const { type } = event
  if (type === 'room-created') {
    const room = await row(
      'SELECT id,name,expires FROM public_rooms WHERE id=$1 AND invite_digest IS NULL AND expires>now()',
      [event.id],
    )
    if (room)
      for (const s of sockets())
        if (s.data.expires > Date.now()) s.emit(type, roomInfo(room))
    return
  }
  if (type === 'exit' || type === 'blocked') {
    for (const s of sockets()) {
      if (type === 'exit' && s.data.id === event.sender) s.disconnect(true)
      else if (
        (event.peers || [event.sender, event.target]).includes(s.data.id)
      )
        s.emit('refresh')
    }
    return
  }
  const data =
    type === 'message' ? await row(select + ' AND m.id=$1', [event.id]) : event
  if (!data) return
  const d = uuid.safeParse(data.room).success
    ? await row('SELECT a,b FROM dialogs WHERE id=$1 AND expires>now()', [
        data.room,
      ])
    : null
  // Recipient checks also apply to typing and delete notifications.
  let members = null
  if (data.room?.startsWith('r:')) {
    const group = await row(
      `SELECT CASE WHEN invite_digest IS NOT NULL THEN
       ARRAY(SELECT member FROM room_members WHERE room=$1) END AS audience
       FROM public_rooms WHERE id=$1 AND expires>now()`,
      [data.room],
    )
    if (!group) return
    if (group.audience) members = new Set(group.audience)
  } else if (!d && data.room !== 'global') return
  const blocked = data.sender
    ? new Set(
        (
          await pool.query(
            'SELECT CASE WHEN actor=$1 THEN target ELSE actor END other FROM blocks WHERE $1 IN(actor,target)',
            [data.sender],
          )
        ).rows.map((x) => x.other),
      )
    : new Set()
  for (const s of sockets()) {
    const id = s.data.id
    if (
      s.data.expires <= Date.now() ||
      blocked.has(id) ||
      (members && !members.has(id)) ||
      (d && ![d.a, d.b].includes(id))
    )
      continue
    if (s.conn.writeBuffer.length > 64) {
      s.conn.close()
      continue
    }
    if (type === 'typing') s.volatile.emit(type, data)
    else s.emit(type, data)
  }
}
let tail = Promise.resolve()
function shutdown() {
  ready = false
  io.close(() => pool.end().finally(() => process.exit()))
  setTimeout(() => process.exit(1), 10000).unref()
}
try {
  if (process.env.MIGRATE_ON_START === 'true') {
    const { execFileSync } = await import('node:child_process')
    execFileSync(process.execPath, [resolve(root, 'server/src/migrate.js')], {
      stdio: 'inherit',
    })
  }
  await storage.init()
  const listener = await pool.connect()
  listener.on('error', () => process.exit(1))
  listener.on('notification', (n) => {
    if (++queued > 512) process.exit(1)
    tail = tail
      .then(() => broadcast(JSON.parse(n.payload)))
      .catch((err) => {
        problem(err)
        for (const s of sockets()) s.conn.close()
      })
      .finally(() => queued--)
  })
  await listener.query('LISTEN blur')
  await listener.query(
    'SELECT vault, invite_digest FROM public_rooms, room_members LIMIT 0',
  )
  app.locals.roomSalt = (
    await listener.query('SELECT salt FROM room_kdf')
  ).rows[0].salt
  ready = true
  http.setTimeout(120000)
  http.listen(config.port, config.production ? '0.0.0.0' : '127.0.0.1', () =>
    log('listening'),
  )
  setInterval(() => {
    const ids = [...sockets()].map((s) => s.data.id)
    if (ids.length)
      pool
        .query(
          "UPDATE members SET present_until=now()+interval '45 seconds' WHERE id=ANY($1)",
          [ids],
        )
        .catch(problem)
    log('metrics', {
      connected: ids.length,
      posts,
      errors,
      queued,
      rss: process.memoryUsage().rss,
    })
  }, 20000).unref()
  let sweeping = false
  setInterval(async () => {
    if (sweeping) return
    sweeping = true
    try {
      await cleanup()
    } catch (e) {
      problem(e)
    } finally {
      sweeping = false
    }
  }, 60000).unref()
  for (const signal of ['SIGTERM', 'SIGINT'])
    process.once(signal, () => {
      listener.release(true)
      shutdown()
    })
} catch (err) {
  problem(err)
  process.exit(1)
}
