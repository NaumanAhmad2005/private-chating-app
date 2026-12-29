import { z } from 'zod'
import { config } from './config.js'
import { pool, row, check, transaction, limit, notify, hash } from './db.js'
export const uuid = z.uuid()
export const room = z.string().min(1).max(40)
export const num = z.number().int().positive().max(2147483647)
export const visible =
  'NOT EXISTS(SELECT FROM blocks WHERE (actor=$1 AND target=m.sender) OR (target=$1 AND actor=m.sender))'
// Use the same membership rule for the directory, all actions and file transfers.
const roomAccess =
  '(invite_digest IS NULL OR EXISTS (SELECT FROM room_members WHERE room=public_rooms.id AND member=$1))'
export async function access(u, id, db = pool) {
  room.parse(id)
  if (id === 'global') return {}
  if (id.startsWith('r:')) {
    const group = await row(
      `SELECT expires,vault,invite_digest IS NOT NULL AS restricted FROM public_rooms WHERE id=$2 AND expires>now() AND ${roomAccess}`,
      [u.id, id],
      db,
    )
    check(group, 'Room expired or unavailable')
    return group
  }
  check(uuid.safeParse(id).success)
  const d = await row(
    `SELECT * FROM dialogs WHERE id=$2 AND $1 IN(a,b) AND expires>now()
 AND NOT EXISTS(SELECT FROM blocks WHERE actor IN(a,b) AND target IN(a,b))`,
    [u.id, id],
    db,
  )
  check(d, 'Conversation expired or unavailable')
  return d
}
export const select = `SELECT m.*,p.alias,coalesce((SELECT json_agg(json_build_object('id',id,'name',name,'bytes',bytes,'mime',mime,'unscanned',unscanned)) FROM files WHERE message=m.id),'[]') files FROM messages m JOIN members p ON p.id=m.sender WHERE m.expires>now()`
export const roomInfo = ({
  id,
  name,
  expires,
  vault,
  restricted = false,
  owner = false,
}) => ({
  id,
  name,
  expires,
  kind: 'room',
  vault,
  restricted,
  owner,
  scope: restricted ? 'Private room' : 'Public room',
})
// Credentials are separate from the client-side AES keys. Only return a
// wrapped key for the specific credential presented on join.
const token = z.string().regex(/^[A-Za-z0-9_-]{43}$/)
const box = z.string().regex(/^[A-Za-z0-9_-]{80}$/)
const invites = z
  .object({
    passwordAuth: token,
    passwordBox: box,
    linkAuth: token,
    linkBox: box,
  })
  .strict()
const roomFields =
  'id,name,expires,vault,invite_digest IS NOT NULL AS restricted,creator=$1 AS owner'
async function joinRoom(user, data) {
  await limit('join-room' + user.id, 12)
  const { method, auth } = z
    .object({ method: z.enum(['password', 'link']), auth: token })
    .strict()
    .parse(data)
  const [digest, wrapped] =
    method === 'link'
      ? ['link_digest', 'link_box']
      : ['invite_digest', 'password_box']
  return transaction(async (db) => {
    const group = await row(
      `SELECT ${roomFields},${wrapped} AS wrapped FROM public_rooms WHERE ${digest}=$2 AND vault IS NOT NULL AND expires>now() FOR UPDATE`,
      [user.id, hash(auth)],
      db,
    )
    check(group, 'Incorrect password or expired invitation.')
    await db.query(
      'INSERT INTO room_members(room,member) VALUES($1,$2) ON CONFLICT DO NOTHING',
      [group.id, user.id],
    )
    return { ...roomInfo(group), wrapped: group.wrapped }
  })
}
async function renewInvite(user, data) {
  await limit('renew-room' + user.id, 10)
  const parsed = invites.extend({ room }).parse(data)
  const { passwordAuth, passwordBox, linkAuth, linkBox } = parsed
  try {
    const updated = await row(
      `UPDATE public_rooms SET invite_digest=$3,password_box=$4,link_digest=$5,link_box=$6 WHERE id=$1 AND creator=$2 AND vault IS NOT NULL AND expires>now() AND invite_digest<>$3 RETURNING id`,
      [
        parsed.room,
        user.id,
        hash(passwordAuth),
        passwordBox,
        hash(linkAuth),
        linkBox,
      ],
    )
    check(
      updated,
      'Only the creator can change the password. Choose a new password.',
    )
    return updated
  } catch (err) {
    if (err.code === '23505') check(false, 'Choose a different password.', 409)
    throw err
  }
}
export async function createRoom(user, data) {
  const input = z
    .object({
      name: z.string().max(100),
      visibility: z.enum(['public', 'private']).default('public'),
      encryption: invites.extend({ vault: uuid }).optional(),
    })
    .strict()
    .parse(data)
  const name = input.name.trim().replace(/\s+/gu, ' ')
  check(
    /^[\p{L}\p{N}][\p{L}\p{M}\p{N} _-]{0,39}$/u.test(name),
    'Use 1–40 letters, numbers, spaces, underscores or hyphens. Start with a letter or number.',
    400,
  )
  check(
    name.toLowerCase() !== 'global lounge',
    'This room already exists.',
    409,
  )
  await limit('room' + user.id, 10)
  return transaction(async (db) => {
    await db.query('SELECT pg_advisory_xact_lock(9003)')
    await db.query('DELETE FROM public_rooms WHERE expires<=now()')
    const stats = await row(
      'SELECT count(*) total, count(*) FILTER (WHERE creator=$1) own FROM public_rooms',
      [user.id],
      db,
    )
    check(
      stats.own < 5 && stats.total < 100,
      'Room limit reached. Try again after a room expires.',
      409,
    )
    const e = input.encryption
    check(
      Boolean(e) === (input.visibility === 'private'),
      'Private rooms require an updated client and password.',
      400,
    )
    const created = await row(
      `INSERT INTO public_rooms(name,creator,invite_digest,vault,password_box,link_digest,link_box)
    VALUES($1,$2,$3,$4,$5,$6,$7) ON CONFLICT DO NOTHING RETURNING id,name,expires,vault`,
      [
        name,
        user.id,
        e ? hash(e.passwordAuth) : null,
        e?.vault,
        e?.passwordBox,
        e ? hash(e.linkAuth) : null,
        e?.linkBox,
      ],
      db,
    )
    check(
      created,
      e ? 'Choose a different room password.' : 'This room already exists.',
      409,
    )
    if (e) {
      await db.query('INSERT INTO room_members(room,member) VALUES($1,$2)', [
        created.id,
        user.id,
      ])
      return roomInfo({ ...created, restricted: true, owner: true })
    }
    await notify(db, { type: 'room-created', id: created.id })
    return roomInfo(created)
  })
}
export async function state(u) {
  const list = [
    { id: 'global', name: 'Global lounge', kind: 'global', scope: 'Everyone' },
  ]
  const groups = await pool.query(
    `SELECT ${roomFields} FROM public_rooms WHERE expires>now() AND ${roomAccess} ORDER BY created DESC LIMIT 100`,
    [u.id],
  )
  list.push(...groups.rows.map(roomInfo))
  const dm = (
    await pool.query(
      `SELECT d.id,d.expires,p.id peer,p.alias name,p.pub,p.present_until>now() online,r.cursor seen,'dm' kind
 FROM dialogs d JOIN members p ON p.id=CASE WHEN a=$1 THEN b ELSE a END
 LEFT JOIN reads r ON r.member=p.id AND r.room=d.id::text WHERE $1 IN(a,b) AND d.expires>now()
 AND NOT EXISTS(SELECT FROM blocks WHERE actor IN(a,b) AND target IN(a,b)) ORDER BY d.expires DESC LIMIT 100`,
      [u.id],
    )
  ).rows
  const all = list.concat(dm)
  // Index probes bound unread work even in busy global rooms.
  const stats = (
    await pool.query(
      `SELECT x.room,
 (SELECT id FROM messages m WHERE m.room=x.room AND m.expires>now() AND ${visible} ORDER BY m.id DESC LIMIT 1) latest,
 (SELECT count(*)::int FROM (SELECT 1 FROM messages m WHERE m.room=x.room AND m.id>coalesce(r.cursor,0)
 AND m.expires>now() AND m.sender<>$1 AND m.sent>$3 AND ${visible} ORDER BY m.id DESC LIMIT 100) pending) unread
 FROM unnest($2::text[]) x(room) LEFT JOIN reads r ON r.member=$1 AND r.room=x.room`,
      [u.id, all.map((c) => c.id), u.created],
    )
  ).rows
  return all.map((c) => ({ ...c, ...stats.find((s) => s.room === c.id) }))
}
const schema = z
  .object({
    room,
    nonce: uuid,
    body: z.string().max(15500),
    reply: num.nullish(),
    files: z.array(uuid).max(4).default([]),
  })
  .strict()
export async function send(u, data) {
  const v = schema.parse(data)
  await limit('post' + u.id, config.posts)
  return transaction(async (db) => {
    const d = await access(u, v.room, db)
    check(v.body.trim() || v.files.length, 'Empty message', 400)
    if (d.restricted) {
      check(
        d.vault && /^e1\.[A-Za-z0-9_-]{39,}$/.test(v.body),
        'An encrypted message is required. Refresh Blur Talk.',
        400,
      )
    } else
      check(
        d.id
          ? !v.body || /^[A-Za-z0-9+/]{38,}={0,2}$/.test(v.body)
          : v.body.length <= 3000,
        'Invalid text',
        400,
      )
    await db.query('SELECT pg_advisory_xact_lock(hashtext($1))', [v.room])
    const old = await row(
      'SELECT id,room FROM messages WHERE sender=$1 AND nonce=$2',
      [u.id, v.nonce],
      db,
    )
    if (old) {
      check(old.room === v.room)
      return old
    }
    if (v.reply)
      check(
        await row(
          'SELECT FROM messages m WHERE id=$2 AND room=$3 AND expires>now() AND ' +
            visible,
          [u.id, v.reply, v.room],
          db,
        ),
      )
    const m = await row(
      `INSERT INTO messages(room,sender,nonce,body,reply,expires) VALUES($1,$2,$3,$4,$5,coalesce($6::timestamptz,now()+interval '24 hours')) RETURNING id,expires`,
      [v.room, u.id, v.nonce, v.body, v.reply, d.expires],
      db,
    )
    if (v.files.length)
      check(
        (
          await db.query(
            'UPDATE files SET message=$1,expires=$2 WHERE owner=$3 AND room=$4 AND id=ANY($5) AND expires>now() AND message IS NULL AND mime IS NOT NULL',
            [m.id, m.expires, u.id, v.room, v.files],
          )
        ).rowCount === v.files.length,
        'Attachment unavailable. Upload again.',
      )
    await notify(db, { type: 'message', id: m.id })
    return m
  })
}
export async function action(u, type, data) {
  if (type === 'joinRoom') return joinRoom(u, data)
  if (type === 'renewInvite') return renewInvite(u, data)
  if (type === 'createRoom') return createRoom(u, data)
  if (type === 'send') return send(u, data)
  if (type === 'dialog') {
    const target = uuid.parse(data.peer)
    check(target !== u.id)
    await limit('dm' + u.id, 30)
    return transaction(async (db) => {
      await db.query('SELECT pg_advisory_xact_lock(9002)')
      const d = await row(
        `INSERT INTO dialogs(a,b,expires) SELECT least(id,$1),greatest(id,$1),least(expires,$3) FROM members WHERE id=$2 AND expires>now()
 AND NOT EXISTS(SELECT FROM blocks WHERE actor IN($1,$2) AND target IN($1,$2))
 AND (SELECT count(*) FROM dialogs WHERE $1 IN(a,b) AND expires>now())<100
 AND (SELECT count(*) FROM dialogs WHERE $2 IN(a,b) AND expires>now())<100
 ON CONFLICT(a,b) DO UPDATE SET expires=dialogs.expires RETURNING id`,
        [u.id, target, u.expires],
        db,
      )
      check(d, 'Conversation unavailable or limit reached')
      return d
    })
  }
  const id = room.parse(data.room)
  const d = await access(u, id)
  if (type === 'history') {
    await limit('history' + u.id, 90)
    const before = num.parse(data.before ?? 2147483647)
    return (
      await pool.query(
        select +
          ' AND ' +
          visible +
          ' AND room=$2 AND m.id<$3 ORDER BY m.id DESC LIMIT 40',
        [u.id, id, before],
      )
    ).rows.reverse()
  }
  if (type === 'typing') {
    await limit('typing' + u.id, 60)
    await notify(pool, { type, room: id, sender: u.id, alias: u.alias })
    return
  }
  if (type === 'read') {
    const r = await row(
      `INSERT INTO reads SELECT $1,$2,m.id FROM messages m WHERE room=$2 AND m.id=$3 AND m.expires>now() AND ${visible}
 ON CONFLICT(member,room) DO UPDATE SET cursor=excluded.cursor WHERE reads.cursor<excluded.cursor RETURNING cursor`,
      [u.id, id, num.parse(data.id)],
    )
    if (r && d.id)
      await notify(pool, { type, room: id, sender: u.id, id: r.cursor })
    return
  }
  if (type === 'report') {
    await limit('reports' + u.id, 10)
    await pool.query(
      `INSERT INTO reports SELECT id,$1,$4 FROM messages m WHERE room=$2 AND id=$3 AND sender<>$1 AND ${visible} ON CONFLICT DO NOTHING`,
      [
        u.id,
        id,
        num.parse(data.id),
        z.enum(['Spam', 'Harassment', 'Unsafe content']).parse(data.reason),
      ],
    )
    return
  }
  if (type === 'delete') {
    const mid = num.parse(data.id)
    await transaction(async (db) => {
      const m = await row(
        'SELECT sender FROM messages WHERE id=$1 AND room=$2 FOR UPDATE',
        [mid, id],
        db,
      )
      check(m && (m.sender === u.id || (u.moderator && !d.id)))
      await db.query('UPDATE files SET expires=now() WHERE message=$1', [mid])
      await db.query('DELETE FROM messages WHERE id=$1', [mid])
      await notify(db, { type, id: mid, room: id })
    })
    return
  }
  check(false)
}
