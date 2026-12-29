import { io } from 'socket.io-client'
import { useEffect, useRef, useState } from 'react'
import { shared, decrypt, encrypt } from '../utils/encryption'
export async function api(path, method = 'GET', body) {
  const r = await fetch('/api/' + path, {
    method,
    headers: body ? { 'Content-Type': 'application/json' } : {},
    body: JSON.stringify(body),
  })
  if (r.status === 401) location.reload()
  const value = await r.json()
  if (!r.ok) throw Error(value.error)
  return value
}
export function useSocket(user, active, open, notice) {
  const [rooms, setRooms] = useState([]),
    [messages, setMessages] = useState([]),
    [online, setOnline] = useState(false),
    [typing, setTyping] = useState(''),
    [status, setStatus] = useState('Connecting…'),
    [more, setMore] = useState(false)
  const ref = useRef({ drafts: {}, current: active }),
    s = ref.current
  s.current = active
  const room = rooms.find((c) => c.id === active)
  const [, render] = useState(0)
  const draft = (s.drafts[active] ??= { text: '', files: [] })
  function update(change = {}) {
    if (!draft.busy && Object.keys(change).length)
      Object.assign(draft, change, { nonce: null, error: null })
    render((n) => n + 1)
  }
  async function call(event, data) {
    if (!s.socket?.connected) throw Error('Offline. Reconnect and retry.')
    const r = await s.socket.timeout(7000).emitWithAck(event, data)
    if (r.error) throw Error(r.error)
    return r.result
  }
  function addRoom(room) {
    setRooms((list) =>
      list.some((c) => c.id === room.id)
        ? list
        : [
            ...list.filter((c) => c.kind === 'global'),
            room,
            ...list.filter((c) => c.kind !== 'global'),
          ],
    )
  }
  async function enterRoom(event, data) {
    const { code, ...group } = await call(event, data)
    s.ticket = (s.ticket || 0) + 1
    addRoom(group)
    open(group.id)
    return { id: group.id, code }
  }
  async function refresh() {
    const ticket = (s.ticket = (s.ticket || 0) + 1)
    const list = await api('rooms')
    if (ticket !== s.ticket) return
    setRooms(list)
    if (s.current && !list.some((c) => c.id === s.current)) {
      open('global')
      notice('Conversation expired or unavailable')
    }
  }
  useEffect(() => {
    const socket = (s.socket = io({
      transports: ['websocket'],
      auth: { id: user.id },
    }))
    socket.on('connect', () => {
      setOnline(true)
      refresh().catch((e) => notice(e.message))
    })
    socket.on('disconnect', (why) => {
      setOnline(false)
      if (why === 'io server disconnect') location.reload()
    })
    socket.on('connect_error', (e) => {
      setStatus('Reconnecting…')
      if (e.message === 'Session expired') location.reload()
      else if (!socket.active) setTimeout(() => socket.connect(), 5000)
    })
    socket.on('room-created', addRoom)
    socket.on('refresh', () => {
      refresh().catch(() => {})
      s.reload?.()
    })
    socket.on('message', (m) => {
      if (s.current === m.room) s.receive?.([m])
      else {
        setRooms((list) => {
          if (!list.some((c) => c.id === m.room)) {
            setTimeout(() => refresh().catch(() => {}), 30)
            return list
          }
          return list.map((c) =>
            c.id === m.room
              ? {
                  ...c,
                  latest: m.id,
                  unread: (c.unread || 0) + Number(m.sender !== user.id),
                }
              : c,
          )
        })
        if (m.sender !== user.id && m.room.length === 36)
          notice('New private message from ' + m.alias)
      }
    })
    socket.on('delete', (m) =>
      setMessages((list) => list.filter((x) => x.id !== m.id)),
    )
    socket.on('read', (m) => {
      if (m.sender !== user.id)
        setRooms((list) =>
          list.map((c) => (c.id === m.room ? { ...c, seen: m.id } : c)),
        )
    })
    socket.on('typing', (m) => {
      if (s.current === m.room && m.sender !== user.id) {
        setTyping(m.alias)
        clearTimeout(s.timer)
        s.timer = setTimeout(() => setTyping(''), 2600)
      }
    })
    const timer = setInterval(() => {
      if (socket.connected) refresh().catch(() => {})
      setMessages((ms) => ms.filter((m) => Date.parse(m.expires) > Date.now()))
    }, 30000)
    const expiry = setTimeout(
      () => location.reload(),
      Math.max(0, Date.parse(user.expires) - Date.now() + 100),
    )
    return () => {
      socket.disconnect()
      clearInterval(timer)
      clearTimeout(expiry)
    }
  }, [])
  useEffect(() => {
    if (!online) return
    setTyping('')
    setMessages([])
    setMore(false)
    setStatus('Loading messages…')
    if (!room) {
      s.history = null
      s.reload = null
      return
    }
    let live = true
    const key = room.peer ? shared(user.pub, room.pub).catch(() => null) : null
    s.key = key
    async function receive(rows, older = false) {
      const k = await key
      if (room.peer && !k) {
        if (live)
          setStatus(
            'Private keys unavailable. Both members need a browser with secure storage.',
          )
        return
      }
      const decoded = k
        ? await Promise.all(
            rows.map(async (m) => ({ ...m, body: await decrypt(k, m.body) })),
          )
        : rows
      if (!live) return
      setStatus('')
      setMessages((list) => {
        const all = Array.from(
          new Map([...list, ...decoded].map((m) => [m.id, m])).values(),
        ).sort((a, b) => a.id - b.id)
        return older ? all.slice(0, 160) : all.slice(-160)
      })
    }
    s.receive = receive
    s.history = async (before) => {
      try {
        const rows = await call('history', { room: active, before })
        if (live) {
          setMore(rows.length === 40)
          await receive(rows, !!before)
        }
      } catch (e) {
        if (live) setStatus(e.message)
      }
    }
    s.reload = () => {
      setMessages([])
      s.history()
    }
    s.history()
    return () => {
      live = false
      s.receive = null
    }
  }, [active, online, room?.id])
  const last = messages.at(-1)
  useEffect(() => {
    if (!online || !last || last.room !== active) return
    const mark = () => {
      if (!document.hidden)
        call('read', { room: active, id: last.id })
          .then(() =>
            setRooms((list) =>
              list.map((c) => (c.id === active ? { ...c, unread: 0 } : c)),
            ),
          )
          .catch(() => {})
    }
    const t = setTimeout(mark, 300)
    document.addEventListener('visibilitychange', mark)
    return () => {
      clearTimeout(t)
      document.removeEventListener('visibilitychange', mark)
    }
  }, [last?.id, active, online, room?.unread])
  async function send() {
    draft.busy = true
    update()
    try {
      draft.nonce ??=
        crypto.randomUUID?.() ??
        '10000000-1000-4000-8000-100000000000'.replace(/[018]/g, (c) =>
          (
            Number(c) ^
            (crypto.getRandomValues(new Uint8Array(1))[0] &
              (15 >> (Number(c) / 4)))
          ).toString(16),
        )
      const body = room.peer
        ? await encrypt(await s.key, draft.text.trim())
        : draft.text.trim()
      await call('send', {
        body,
        nonce: draft.nonce,
        room: active,
        files: draft.files.map((f) => f.id),
        reply: draft.reply?.id,
      })
      Object.assign(draft, {
        text: '',
        files: [],
        reply: null,
        error: null,
        nonce: null,
      })
    } catch (e) {
      draft.error = e.message
    } finally {
      draft.busy = false
      update()
    }
  }
  return {
    rooms,
    room,
    messages,
    online,
    typing,
    status,
    more,
    call,
    refresh,
    history: s.history,
    reload: s.reload,
    enterRoom,
    composer: {
      draft,
      update,
      send,
      room,
      disabled: !online || !!status,
      typing: () => {
        if (!(Date.now() - s.typed < 1500)) {
          s.typed = Date.now()
          call('typing', { room: active }).catch(() => {})
        }
      },
    },
  }
}
