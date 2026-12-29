export function keyStore(value, id = 'current') {
  return new Promise((resolve, reject) => {
    const request = indexedDB.open('blur-private', 1)
    request.onupgradeneeded = () => request.result.createObjectStore('keys')
    request.onerror = () => reject(request.error)
    request.onsuccess = () => {
      const db = request.result
      const tx = db.transaction('keys', 'readwrite'),
        store = tx.objectStore('keys')
      // Sweep expired room keys on startup and subsequent key accesses.
      if (value !== null) {
        const scan = store.openCursor()
        scan.onsuccess = () => {
          const cursor = scan.result
          if (!cursor) return
          if (cursor.value.expires <= Date.now()) cursor.delete()
          cursor.continue()
        }
      }
      const op =
        value === null
          ? store.clear()
          : value
            ? store.put(value, id)
            : store.get(id)
      tx.oncomplete = () => {
        db.close()
        resolve(op.result)
      }
      tx.onabort = () => reject(tx.error)
    }
  })
}
const encode = (bytes) => btoa(String.fromCharCode(...new Uint8Array(bytes)))
const decode = (s) => Uint8Array.from(atob(s), (c) => c.charCodeAt(0))
const algorithm = { name: 'ECDH', namedCurve: 'P-256' }
export const forget = () => keyStore(null).catch(() => {})
export async function generate() {
  try {
    const pair = await crypto.subtle.generateKey(algorithm, false, [
      'deriveKey',
    ])
    const pub = encode(await crypto.subtle.exportKey('spki', pair.publicKey))
    await keyStore({ pub, key: pair.privateKey })
    return pub
  } catch {
    return null
  }
}
export async function shared(pub, peer) {
  const own = await keyStore()
  if (!pub || own?.pub !== pub || !peer)
    throw Error('Private keys unavailable in this browser')
  const publicKey = await crypto.subtle.importKey(
    'spki',
    decode(peer),
    algorithm,
    false,
    [],
  )
  return crypto.subtle.deriveKey(
    { name: 'ECDH', public: publicKey },
    own.key,
    { name: 'AES-GCM', length: 256 },
    false,
    ['encrypt', 'decrypt'],
  )
}
export async function encrypt(key, text) {
  if (!text) return ''
  const iv = crypto.getRandomValues(new Uint8Array(12))
  const bytes = await crypto.subtle.encrypt(
    { name: 'AES-GCM', iv },
    key,
    new TextEncoder().encode(text),
  )
  return encode([...iv, ...new Uint8Array(bytes)])
}
export async function decrypt(key, text) {
  if (!text) return ''
  try {
    const bytes = decode(text)
    return new TextDecoder().decode(
      await crypto.subtle.decrypt(
        { name: 'AES-GCM', iv: bytes.slice(0, 12) },
        key,
        bytes.slice(12),
      ),
    )
  } catch {
    return 'Unable to decrypt this message'
  }
}
