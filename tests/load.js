import { join } from './client.js'
import { setTimeout as sleep } from 'node:timers/promises'
import { execFileSync } from 'node:child_process'
import os from 'node:os'
const pid = process.env.SERVER_PID
if (!/^\d+$/.test(pid)) throw Error('Specify SERVER_PID')
const sample = () =>
  execFileSync('ps', ['-p', pid, '-o', 'time=,rss='], { encoding: 'utf8' })
    .trim()
    .split(/\s+/)
const cpu = (s) => s.split(':').reduce((n, t) => n * 60 + Number(t), 0)
const clients = [],
  acks = [],
  received = [],
  uploads = [],
  starts = new Map(),
  jobs = []
let lost = 0,
  duplicates = 0,
  failed = 0,
  transferErrors = 0,
  peak = 0
for (let i = 0; i < 500; i += 10) {
  await Promise.all(
    Array.from({ length: 10 }, async () => {
      const c = await join().catch(() => null)
      if (!c) return
      clients.push(c)
      const seen = new Set()
      c.socket.on('disconnect', () => lost++)
      c.socket.on('message', (m) => {
        if (!starts.has(m.nonce)) return
        if (seen.has(m.nonce)) {
          duplicates++
          return
        }
        seen.add(m.nonce)
        received.push(performance.now() - starts.get(m.nonce))
      })
    }),
  )
  await sleep(80)
}
console.log({ connected: clients.length })
if (!clients.length) process.exit(1)
const before = sample(),
  start = performance.now()
const bytes = Buffer.alloc(262144, 97)
async function transfer(c) {
  const t = performance.now()
  const f = await (
    await c.api('files?room=global&name=notes.txt', {
      method: 'POST',
      body: bytes,
    })
  ).json()
  if (
    !bytes.equals(
      Buffer.from(await (await c.api('files/' + f.id)).arrayBuffer()),
    )
  )
    throw Error()
  uploads.push(performance.now() - t)
}
for (let i = 0; i < 600; i++) {
  await sleep(Math.max(0, start + 100 * i - performance.now()))
  const c = clients[i % clients.length],
    nonce = crypto.randomUUID(),
    t = performance.now()
  starts.set(nonce, t)
  jobs.push(
    c
      .send('global', 'Synthetic discussion '.repeat(6), { nonce })
      .then(() => acks.push(performance.now() - t))
      .catch(() => failed++),
  )
  if (i % 10 === 0) {
    jobs.push(
      transfer(clients[(i / 10) % clients.length]).catch(
        () => transferErrors++,
      ),
    )
    peak = Math.max(peak, +sample()[1])
  }
}
await Promise.all(jobs)
await sleep(1500)
const end = sample(),
  duration = (performance.now() - start) / 1000
function stats(a) {
  a.sort((x, y) => x - y)
  return [
    a.length,
    ...[0.5, 0.95, 0.99].map(
      (p) => Math.round(a[Math.ceil(a.length * p) - 1] * 100) / 100,
    ),
  ]
}
console.log({
  host: [
    os.release(),
    os.cpus()[0].model,
    os.cpus().length,
    os.totalmem() / 2 ** 30,
    process.version,
  ],
  duration,
  lost,
  failed,
  duplicates,
  missing: 300000 - received.length,
  transferErrors,
  acks: stats(acks),
  received: stats(received),
  uploads: stats(uploads),
  peakMiB: peak / 1024,
  cpu: (100 * (cpu(end[0]) - cpu(before[0]))) / duration,
})
process.exitCode = +(
  clients.length !== 500 ||
  !!(lost + failed + duplicates + transferErrors) ||
  received.length !== 300000 ||
  stats(received)[2] >= 500 ||
  stats(received)[3] >= 1000 ||
  stats(acks)[2] >= 250 ||
  stats(uploads)[2] >= 2000 ||
  peak >= 524288 ||
  (100 * (cpu(end[0]) - cpu(before[0]))) / duration >= 85
)
clients.forEach((c) => c.socket.close())
