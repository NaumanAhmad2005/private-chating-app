import test from 'node:test'
import assert from 'node:assert/strict'
import { once } from 'node:events'
import { join } from './client.js'
import { pool } from '../server/src/db.js'
import { cleanup } from '../server/src/files.js'
test('isolation, retries, reconnection, files and cleanup', async (t) => {
  const a = await join(),
    b = await join(),
    c = await join()
  t.after(async () => {
    for (const x of [a, b, c]) x.socket.close()
  })
  const history = (x, room) => x.call('history', { room })
  await assert.rejects(history(b, 'north-general'))
  await assert.rejects(c.send('collab'))
  const name = 'Study ' + crypto.randomUUID().slice(0, 8)
  const { id: publicId } = await a.call('createRoom', { name })
  await assert.rejects(b.call('createRoom', { name: name.toUpperCase() }))
  await assert.rejects(b.call('createRoom', { name: '  ' }))
  await assert.rejects(c.send('r:' + crypto.randomUUID()))
  const nonce = crypto.randomUUID(),
    sent = await a.send(publicId, 'hello', { nonce })
  assert.equal((await a.send(publicId, 'hello', { nonce })).id, sent.id)
  assert.equal(
    (await history(b, publicId)).filter((m) => m.nonce === nonce).length,
    1,
  )
  await pool.query('UPDATE public_rooms SET expires=now() WHERE id=$1', [
    publicId,
  ])
  await assert.rejects(history(a, publicId))
  await assert.rejects(b.send(publicId))
  const { id: room } = await a.call('dialog', { peer: b.id })
  await assert.rejects(history(c, room))
  const upload = async (name = 'file.txt') =>
    (
      await a.api('files?room=' + room + '&name=' + name, {
        method: 'POST',
        body: 'hello',
      })
    ).json()
  await assert.rejects(upload('file.exe'))
  const f = await upload(),
    path = 'files/' + f.id
  await assert.rejects(b.api(path))
  await assert.rejects(a.send('global', '', { files: [f.id] }))
  b.socket.disconnect()
  const m = await a.send(room, '', { files: [f.id] })
  b.socket.connect()
  await once(b.socket, 'connect')
  assert.equal((await history(b, room))[0].id, m.id)
  assert.equal(await (await b.api(path)).text(), 'hello')
  await assert.rejects(c.api(path))
  await assert.rejects(b.call('delete', { room, id: m.id }))
  await b.call('report', { room, id: m.id, reason: 'Spam' })
  await assert.rejects(b.api('reports'))
  await b.api('block/' + a.id, { method: 'POST' })
  await assert.rejects(b.api(path))
  await assert.rejects(history(a, room))
  await pool.query('UPDATE files SET expires=now() WHERE id=$1', [f.id])
  await cleanup()
  assert.equal(
    (await pool.query('SELECT FROM files WHERE id=$1', [f.id])).rowCount,
    0,
  )
  await a.api('session', { method: 'DELETE' })
  await assert.rejects(a.api('rooms'))
})
test('one-time grants, moderation and private report redaction', async (t) => {
  const voucher = crypto.randomUUID()
  const { hash } = await import('../server/src/db.js')
  await pool.query(
    "INSERT INTO vouchers(digest,institute,moderator) VALUES($1,'community',true)",
    [hash(voucher)],
  )
  const mod = await join(voucher),
    a = await join(),
    b = await join()
  t.after(() => [mod, a, b].forEach((x) => x.socket.disconnect()))
  await assert.rejects(join(voucher))
  const { id: room } = await a.call('dialog', { peer: b.id })
  const secret = 'x'.repeat(48)
  const m = await a.send(room, secret)
  await b.call('report', { room, id: m.id, reason: 'Spam' })
  const reports = await (await mod.api('reports')).json()
  assert(
    reports.some(
      (r) => r.id === m.id && r.room === 'private' && !r.body.includes(secret),
    ),
  )
  await assert.rejects(mod.call('history', { room }))
  await mod.api('reports/' + m.id, { method: 'DELETE' })
  assert.equal((await b.call('history', { room })).length, 0)
  await a.api('session', { method: 'DELETE' })
  await assert.rejects(b.call('history', { room }))
})
test.after(() => pool.end())
test(
  'a second app process receives only authorized notifications',
  { timeout: 15000 },
  async (t) => {
    const { spawn } = await import('node:child_process')
    const child = spawn(process.execPath, ['server/src/index.js'], {
      env: { ...process.env, PORT: '3002' },
      stdio: ['ignore', 'pipe', 'inherit'],
    })
    t.after(() => child.kill('SIGTERM'))
    await new Promise((resolve, reject) => {
      child.once('exit', () => reject(Error('Second node did not start')))
      child.stdout.on('data', (b) => {
        if (String(b).includes('listening')) resolve()
      })
    })
    const a = await join(),
      b = await join(undefined, true),
      c = await join(undefined, true)
    t.after(() => [a, b, c].forEach((x) => x.socket.close()))
    let leaked = false
    const nonce = crypto.randomUUID()
    const groupNonce = crypto.randomUUID()
    c.socket.on('message', (m) => {
      if (m.nonce === nonce || m.nonce === groupNonce) leaked = true
    })
    const privateGroup = await a.call('createRoom', {
      name: 'Private group',
      visibility: 'private',
    })
    await b.call('joinRoom', { code: privateGroup.code })
    const groupDelivery = once(b.socket, 'message')
    await a.send(privateGroup.id, 'across nodes', { nonce: groupNonce })
    assert.equal((await groupDelivery)[0].nonce, groupNonce)
    const groupBarrier = once(c.socket, 'message')
    await a.send('global', 'group barrier')
    await groupBarrier
    assert.equal(leaked, false)
    await c.api('block/' + a.id, { method: 'POST' })
    const delivery = once(b.socket, 'message')
    const pub = await a.call('createRoom', {
      name: 'Test ' + nonce.slice(0, 8),
    })
    await a.send(pub.id, 'cross node', { nonce })
    assert.equal((await delivery)[0].nonce, nonce)
    const barrier = once(c.socket, 'message')
    await b.send('global', 'test barrier')
    await barrier
    assert.equal(leaked, false)
  },
)
test(
  'private room membership controls discovery, actions, reports, files and replacement invites',
  { timeout: 15000 },
  async (t) => {
    const voucher = crypto.randomUUID()
    const { hash } = await import('../server/src/db.js')
    await pool.query(
      "INSERT INTO vouchers(digest,institute,moderator) VALUES($1,'community',true)",
      [hash(voucher)],
    )
    const owner = await join(),
      guest = await join(),
      outsider = await join(voucher)
    t.after(() => [owner, guest, outsider].forEach((c) => c.socket.close()))
    const rooms = async (c) => (await c.api('rooms')).json()
    const name = 'Private ' + crypto.randomUUID().slice(0, 8)
    const announced = []
    outsider.socket.onAny((event, data) => announced.push({ event, data }))
    const { id: room, code } = await owner.call('createRoom', {
      name,
      visibility: 'private',
    })
    assert(code && room)
    const mine = (await rooms(owner)).find((c) => c.id === room)
    assert(mine.owner && mine.restricted && !mine.code && !mine.invite_digest)
    assert(!(await rooms(guest)).some((c) => c.id === room))
    await assert.rejects(guest.call('joinRoom', { code: room }))
    await assert.rejects(guest.call('joinRoom', { code: 'AAAAAAAAAAAAAAAA' }))
    const upload = (c) =>
      c.api('files?room=' + room + '&name=hello.txt', {
        method: 'POST',
        body: 'hello',
      })
    await assert.rejects(upload(outsider))
    const file = await (await upload(owner)).json()
    const { id } = await owner.send(room, 'room secret', { files: [file.id] })
    const path = 'files/' + file.id
    await assert.rejects(outsider.api(path))
    for (const event of [
      'read',
      'history',
      'typing',
      'report',
      'delete',
      'renewInvite',
    ])
      await assert.rejects(outsider.call(event, { room, id, reason: 'Spam' }))
    await assert.rejects(outsider.send(room))
    await owner.call('typing', { room })
    const member = await guest.call('joinRoom', {
      code: code.toLowerCase().match(/.{4}/g).join('-'),
    })
    assert.equal(member.id, room)
    assert(!member.owner && !member.code)
    await guest.call('joinRoom', { code })
    assert.equal(await (await guest.api(path)).text(), 'hello')
    await guest.call('report', { room, id, reason: 'Spam' })
    const reported = (await (await outsider.api('reports')).json()).find(
      (m) => m.id === id,
    )
    assert.equal(reported.room, 'private')
    assert(!JSON.stringify(reported).includes('room secret'))
    await assert.rejects(guest.call('renewInvite', { room }))
    const next = await owner.call('renewInvite', { room })
    await assert.rejects(outsider.call('joinRoom', { code }))
    assert.equal((await guest.call('history', { room }))[0].id, id)
    const barrier = once(outsider.socket, 'message')
    await owner.send('global', 'barrier')
    await barrier
    assert(!announced.some((e) => JSON.stringify(e).includes(room)))
    assert(!(await rooms(outsider)).some((c) => c.id === room))
    assert.equal(
      (await outsider.call('joinRoom', { code: next.code })).id,
      room,
    )
    const sameName = await owner.call('createRoom', {
      name,
      visibility: 'public',
    })
    assert.notEqual(sameName.id, room)
    await pool.query('UPDATE public_rooms SET expires=now() WHERE id=$1', [
      room,
    ])
    await assert.rejects(guest.call('joinRoom', { code: next.code }))
    await assert.rejects(guest.api(path))
    await assert.rejects(owner.send(room))
  },
)
