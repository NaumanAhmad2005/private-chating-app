import fs from 'node:fs/promises'
import { createWriteStream, createReadStream } from 'node:fs'
import { pipeline } from 'node:stream/promises'
import { join, extname } from 'node:path'
import { execFile } from 'node:child_process'
import { promisify } from 'node:util'
import { fileTypeFromFile } from 'file-type'
import { config } from './config.js'
import { pool, transaction, row, check, Fault, limit, log } from './db.js'
import { uuid, access, visible } from './chat.js'
const path = (id) => join(config.fileRoot, uuid.parse(id))
export const storage = {
  ready: async () => {
    await fs.access(config.fileRoot, fs.constants.R_OK | fs.constants.W_OK)
    await pool.query('SELECT unscanned FROM files LIMIT 0')
    if (config.databaseFiles)
      await pool.query('SELECT file_id FROM file_chunks LIMIT 0')
  },
  init: () => fs.mkdir(config.fileRoot, { recursive: true, mode: 0o700 }),
  put: (id, req) =>
    pipeline(req, createWriteStream(path(id), { flags: 'wx', mode: 0o600 })),
  get: (id) => createReadStream(path(id)),
  remove: (id) => fs.rm(path(id), { force: true }),
}
// Stage privately for validation. Commit the bytes and metadata atomically.
// Bound each database read so concurrent transfers do not buffer whole files.
const chunkSize = 256 * 1024
async function publish(id, mime, unscanned, bytes) {
  await transaction(async (db) => {
    if (config.databaseFiles) {
      let part = 0,
        total = 0
      for await (const chunk of createReadStream(path(id), {
        highWaterMark: chunkSize,
      })) {
        await db.query(
          'INSERT INTO file_chunks(file_id,part,content) VALUES($1,$2,$3)',
          [id, part++, chunk],
        )
        total += chunk.length
      }
      check(total === bytes, 'Incomplete upload', 400)
    }
    const result = await db.query(
      'UPDATE files SET mime=$1,unscanned=$2 WHERE id=$3 AND expires>now()',
      [mime, unscanned, id],
    )
    check(result.rowCount === 1, 'Upload expired', 410)
  })
}
async function* readChunks(file) {
  let part = 0,
    remaining = file.bytes
  while (remaining > 0) {
    const data = await row(
      'SELECT content FROM file_chunks WHERE file_id=$1 AND part=$2',
      [file.id, part++],
    )
    check(
      data && data.content.length <= remaining,
      'Attachment unavailable',
      410,
    )
    remaining -= data.content.length
    yield data.content
  }
}
async function inspect(id, name) {
  const ext = extname(name)
    .toLowerCase()
    .slice(1)
    .replace(/^jpeg$/, 'jpg')
  let mime
  if (['txt', 'csv', 'md'].includes(ext)) {
    const text = await fs.readFile(path(id), 'utf8')
    check(!/[\u0000-\u0008\uFFFD]/.test(text), 'Invalid text file', 400)
    mime = 'text/plain'
  } else {
    check(
      'pdf docx xlsx pptx zip gz mp3 wav ogg mp4 webm png jpg webp gif'
        .split(' ')
        .includes(ext),
      'Unsupported format',
      400,
    )
    const detected = await fileTypeFromFile(path(id)).catch(() => null)
    check(detected?.ext === ext, 'File type mismatch', 400)
    mime = detected.mime
  }
  if (config.scanner)
    await promisify(execFile)(config.scanner, [path(id)], {
      timeout: 30000,
      maxBuffer: 4096,
    }).catch(() => {
      throw new Fault('Scan failed or file rejected', 422)
    })
  return mime
}
let active = 0
export async function upload(req, res) {
  const u = req.user,
    room = req.query.room,
    name = req.query.name,
    bytes = Number(req.headers['content-length'])
  check(
    typeof name === 'string' && name.length <= 160 && !/[\\/\p{C}]/u.test(name),
    'Invalid filename',
    400,
  )
  check(
    bytes > 0 && bytes <= config.maxFile && !req.headers['transfer-encoding'],
    'Invalid file size',
    413,
  )
  const scope = await access(u, room)
  if (scope.restricted)
    check(
      scope.vault &&
        name === 'encrypted.bin' &&
        req.headers['content-type'] === 'application/vnd.blur.sealed' &&
        bytes > 28,
      'Encrypted file required.',
      400,
    )
  await limit('files' + u.id, 30)
  check(active < 12, 'Upload queue full', 503)
  active++
  let file
  try {
    file = await transaction(async (db) => {
      if (config.databaseFiles) {
        await db.query('SELECT pg_advisory_xact_lock(8072)')
        const usage = await row(
          'SELECT coalesce(sum(bytes),0) used FROM files',
          [],
          db,
        )
        check(
          Number(usage.used) + bytes <= config.fileBudget,
          'Attachment storage full. Try again later.',
          507,
        )
      }
      await db.query('SELECT id FROM members WHERE id=$1 FOR UPDATE', [u.id])
      const space = await row(
        'SELECT coalesce(sum(bytes),0) used,count(*) n FROM files WHERE owner=$1 AND expires>now()',
        [u.id],
        db,
      )
      check(
        Number(space.used) + bytes <= config.quota && space.n < 100,
        'Quota exceeded',
        413,
      )
      return row(
        'INSERT INTO files(owner,room,name,bytes) VALUES($1,$2,$3,$4) RETURNING id',
        [u.id, room, name, bytes],
        db,
      )
    })
    await storage.put(file.id, req)
    // Sealed files never enter the server-side plaintext scanning pipeline.
    const mime = scope.restricted
      ? 'application/vnd.blur.sealed'
      : await inspect(file.id, name)
    const unscanned = Boolean(scope.restricted || !config.scanner)
    await publish(file.id, mime, unscanned, bytes)
    res.json({ ...file, mime, name, bytes, unscanned })
  } catch (err) {
    if (file)
      await pool.query('UPDATE files SET expires=now() WHERE id=$1', [file.id])
    throw err
  } finally {
    active--
    if (file && config.databaseFiles)
      await storage.remove(file.id).catch(() => log('staging_cleanup_failed'))
  }
}
export async function download(req, res) {
  const f = await row(
    `SELECT f.* FROM files f LEFT JOIN messages m ON m.id=f.message WHERE f.id=$2 AND f.mime IS NOT NULL AND f.expires>now() AND (f.owner=$1 OR (m.expires>now() AND ${visible}))`,
    [req.user.id, uuid.parse(req.params.id)],
  )
  check(f)
  await access(req.user, f.room)
  res
    .attachment(f.name)
    .type('application/octet-stream')
    .set('Content-Length', String(f.bytes))
  await pipeline(config.databaseFiles ? readChunks(f) : storage.get(f.id), res)
}
export async function cleanup() {
  const files = await pool.query(
    'SELECT id FROM files WHERE expires<=now() LIMIT 200',
  )
  for (const { id } of files.rows) {
    try {
      await storage.remove(id)
      await pool.query('DELETE FROM files WHERE id=$1 AND expires<=now()', [id])
    } catch {
      log('cleanup_retry')
    }
  }
  await pool.query(`DELETE FROM messages WHERE expires<=now();DELETE FROM dialogs WHERE expires<=now();
 DELETE FROM public_rooms WHERE expires<=now(); DELETE FROM limits WHERE expires<=now();DELETE FROM vouchers WHERE expires<=now();
 DELETE FROM members p WHERE expires<=now() AND NOT EXISTS(SELECT FROM files WHERE owner=p.id)
 AND NOT EXISTS(SELECT FROM reports WHERE actor=p.id) AND NOT EXISTS(SELECT FROM messages WHERE sender=p.id)`)
}
