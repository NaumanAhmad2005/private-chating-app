import { io } from 'socket.io-client'
export const origin =
  process.env.BLUR_TEST_PORT === '3000'
    ? 'http://127.0.0.1:3000'
    : 'http://127.0.0.1:3001'
export async function join(voucher, secondary = false) {
  const endpoint = secondary ? 'http://127.0.0.1:3002' : origin
  const headers = { Origin: origin }
  async function api(path, options = {}) {
    const r = await fetch(endpoint + '/api/' + path, {
      ...options,
      headers: { ...headers, ...options.headers },
    })
    if (!r.ok) throw Error(r.status + ' ' + (await r.text()))
    if (r.headers.has('set-cookie'))
      headers.Cookie = r.headers.get('set-cookie').split(';')[0]
    return r
  }
  const { id } = await (
    await api('session', {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ pub: null, voucher }),
    })
  ).json()
  const socket = io(endpoint, {
    forceNew: true,
    transports: ['websocket'],
    auth: { id },
    extraHeaders: headers,
    reconnection: false,
  })
  await new Promise((resolve, reject) =>
    socket.once('connect', resolve).once('connect_error', reject),
  )
  async function call(type, data) {
    const r = await socket.timeout(8000).emitWithAck(type, data)
    if (r.error) throw Error(r.error)
    return r.result
  }
  return {
    id,
    api,
    call,
    socket,
    send: (room, body = 'hello', opts = {}) =>
      call('send', { room, body, nonce: crypto.randomUUID(), ...opts }),
  }
}
