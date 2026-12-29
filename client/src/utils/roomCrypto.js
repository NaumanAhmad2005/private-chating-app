// Only the authentication output and encrypted key envelopes cross the wire.
// Password entry and link entry use independently derived keys.
import { keyStore } from './encryption.js'
const utf8 = new TextEncoder()
const bytes = (text) => utf8.encode(text)
const b64 = (value) =>
  btoa(String.fromCharCode(...new Uint8Array(value)))
    .replaceAll('+', '-')
    .replaceAll('/', '_')
    .replace(/=+$/, '')
const decode = (value) =>
  Uint8Array.from(atob(value.replaceAll('-', '+').replaceAll('_', '/')), (c) =>
    c.charCodeAt(0),
  )
const random = (n) => crypto.getRandomValues(new Uint8Array(n))
const aes = { name: 'AES-GCM', length: 256 }
const keyId = (user, vault) => user.id + ':' + vault
function requireCrypto() {
  if (!globalThis.crypto?.subtle)
    throw Error('Private rooms need a secure browser connection.')
}
async function seal(key, plaintext, context) {
  const iv = random(12)
  const encrypted = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv, additionalData: bytes(context) },
    key,
    plaintext,
  )
  const packed = new Uint8Array(iv.length + encrypted.byteLength)
  packed.set(iv)
  packed.set(new Uint8Array(encrypted), iv.length)
  return packed
}
async function unseal(key, input, context) {
  return crypto.subtle.decrypt(
    {
      name: 'AES-GCM',
      iv: input.subarray(0, 12),
      additionalData: bytes(context),
    },
    key,
    input.subarray(12),
  )
}
export function validatePassword(password) {
  if (password.trim().length < 12 || password.length > 128)
    throw Error('Use a unique passphrase of 12–128 characters.')
}
export async function credential(method, secret, siteSalt) {
  requireCrypto()
  let raw
  if (method === 'password') {
    validatePassword(secret)
    const pass = await crypto.subtle.importKey(
      'raw',
      bytes(secret.normalize('NFC')),
      'PBKDF2',
      false,
      ['deriveBits'],
    )
    raw = await crypto.subtle.deriveBits(
      {
        name: 'PBKDF2',
        salt: bytes('blur/password/v1/' + siteSalt),
        hash: 'SHA-256',
        iterations: 600000,
      },
      pass,
      256,
    )
  } else {
    if (!/^[a-zA-Z0-9_-]{43}$/.test(secret))
      throw Error('Invalid or outdated invitation.')
    raw = decode(secret)
  }
  const base = await crypto.subtle.importKey('raw', raw, 'HKDF', false, [
    'deriveBits',
    'deriveKey',
  ])
  const params = (label, salt) => ({
    name: 'HKDF',
    hash: 'SHA-256',
    salt: bytes(salt),
    info: bytes('blur/v1/' + method + '/' + label),
  })
  return {
    auth: b64(
      await crypto.subtle.deriveBits(params('access', siteSalt), base, 256),
    ),
    wrappingKey: (vault) =>
      crypto.subtle.deriveKey(params('wrap', vault), base, aes, false, [
        'encrypt',
        'decrypt',
      ]),
  }
}
export async function newInvites(password, siteSalt, existing) {
  requireCrypto()
  const vault = existing?.vault ?? crypto.randomUUID()
  const key =
    existing?.key ??
    (await crypto.subtle.generateKey(aes, true, ['encrypt', 'decrypt']))
  const raw = await crypto.subtle.exportKey('raw', key)
  const link = b64(random(32))
  const pass = await credential('password', password, siteSalt)
  const viaLink = await credential('link', link, siteSalt)
  async function wrap(c) {
    return b64(await seal(await c.wrappingKey(vault), raw, 'blur/key/' + vault))
  }
  return {
    key,
    link,
    vault,
    packet: {
      passwordAuth: pass.auth,
      passwordBox: await wrap(pass),
      linkAuth: viaLink.auth,
      linkBox: await wrap(viaLink),
    },
  }
}
export async function openKey(c, group) {
  const key = await unseal(
    await c.wrappingKey(group.vault),
    decode(group.wrapped),
    'blur/key/' + group.vault,
  )
  return crypto.subtle.importKey('raw', key, aes, Boolean(group.owner), [
    'encrypt',
    'decrypt',
  ])
}
const cache = new Map()
export async function rememberRoom(user, room, key, link) {
  const id = keyId(user, room.vault)
  if (room.owner && !link)
    link = (await roomSecret(user, room).catch(() => null))?.link
  const record = {
    key,
    link,
    expires: Math.min(Date.parse(room.expires), Date.parse(user.expires)),
  }
  cache.delete(id)
  try {
    await keyStore(record, id)
  } catch {
    // Memory-only fallback until reload.
    cache.set(id, record)
  }
}
export async function roomSecret(user, room) {
  const id = keyId(user, room.vault)
  const record =
    cache.get(id) ?? (await keyStore(undefined, id).catch(() => null))
  if (!record?.key || record.expires <= Date.now())
    throw Error('Join again with the room password or invite link.')
  return record
}
const context = (m) =>
  JSON.stringify([
    'blur/message/v1',
    m.room,
    m.sender,
    m.nonce,
    m.reply ?? null,
    m.files.map((f) => f.id ?? f).sort(),
  ])
export async function sealMessage(key, message, text, files) {
  const payload = bytes(JSON.stringify({ text, files }))
  const body = 'e1.' + b64(await seal(key, payload, context(message)))
  if (body.length > 15500)
    throw Error('Shorten the message or filenames and try again.')
  return body
}
export async function openMessage(key, m) {
  try {
    if (!m.body.startsWith('e1.')) throw Error()
    const content = await unseal(key, decode(m.body.slice(3)), context(m))
    const { text, files } = JSON.parse(new TextDecoder().decode(content))
    if (
      typeof text !== 'string' ||
      !Array.isArray(files) ||
      files.length !== m.files.length
    )
      throw Error()
    const decoded = m.files.map((f) => {
      const meta = files.find((x) => x.id === f.id)
      if (
        typeof meta?.name !== 'string' ||
        !allowedName(meta.name) ||
        typeof meta.tag !== 'string'
      )
        throw Error()
      return {
        ...f,
        name: meta.name,
        tag: meta.tag,
        bytes: f.bytes - 28,
        unlock: async (signal) => {
          const res = await fetch('/api/files/' + f.id, { signal })
          if (!res.ok) throw Error()
          const packed = new Uint8Array(await res.arrayBuffer())
          if (b64(packed.slice(0, 12)) !== meta.tag) throw Error()
          return new Blob([await unseal(key, packed, 'blur/file/' + m.room)], {
            type: 'application/octet-stream',
          })
        },
      }
    })
    return { ...m, body: text, files: decoded }
  } catch {
    return {
      ...m,
      body: 'Unable to authenticate this encrypted message.',
      files: [],
    }
  }
}
function allowedName(name) {
  return (
    name.length <= 160 &&
    !/[\\/\p{C}]/u.test(name) &&
    /\.(txt|csv|md|pdf|docx|xlsx|pptx|zip|gz|mp3|wav|ogg|mp4|webm|png|jpe?g|webp|gif)$/i.test(
      name,
    )
  )
}
export async function sealFile(user, room, file) {
  if (!allowedName(file.name)) throw Error('Unsupported filename or file type')
  const { key } = await roomSecret(user, room)
  const packed = await seal(
    key,
    await file.arrayBuffer(),
    'blur/file/' + room.id,
  )
  return {
    blob: new Blob([packed], { type: 'application/vnd.blur.sealed' }),
    tag: b64(packed.slice(0, 12)),
  }
}
