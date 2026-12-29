import React, { useEffect, useState, useRef } from 'react'
import {
  ArrowRight,
  KeyRound,
  UserPlus,
  ArrowLeft,
  Globe2,
  Users,
  Settings,
  Hash,
  Plus,
  Bell,
  ShieldCheck,
  LockKeyhole,
  Sun,
  Moon,
  Reply,
  Flag,
  Trash2,
  CheckCheck,
  Check,
  X,
  MessageCircle,
  Search,
  Ban,
  Clock3,
  EyeOff,
} from 'lucide-react'
import { api, useSocket } from './hooks/useSocket'
import { generate, forget, keyStore } from './utils/encryption'
import { RoomForm, Invite, inviteFromHash } from './components/Rooms'
import { Composer, Files } from './components/MessageInput'
function Brand() {
  return (
    <strong className="brand">
      <i>
        <MessageCircle fill="white" />
        <b>•••</b>
      </i>
      Blur Talk
    </strong>
  )
}
function Avatar({ name }) {
  const n = [...name].reduce((a, c) => a + c.charCodeAt(0), 0)
  return (
    <svg className="avatar" viewBox="0 0 44 44" aria-hidden="true">
      <circle cx="22" cy="22" r="22" fill={'hsl(' + n + ' 72% 83%)'} />
      <path
        fill={'hsl(' + n + ' 57% 40%)'}
        d="M8 37V23a14 14 0 1128 0v14l-7-4-7 4-7-4z"
      />
      <g fill="white">
        <circle cx={16 + (n % 4)} cy="21" r="3" />
        <circle cx={26 + (n % 4)} cy="21" r="3" />
      </g>
      <path d="M20 27q3 3 6 0" fill="none" stroke="white" strokeWidth="1.7" />
    </svg>
  )
}
function Modal({ title, close, children }) {
  const ref = useRef()
  useEffect(() => {
    ref.current.showModal()
  }, [])
  return (
    <dialog ref={ref} aria-label={title} onCancel={close}>
      <header>
        <h2>{title}</h2>
        <button aria-label="Close" onClick={close}>
          <X />
        </button>
      </header>
      {children}
    </dialog>
  )
}
function Join({ info, theme }) {
  const [error, set] = useState(''),
    [busy, wait] = useState(false),
    [rules, show] = useState(false)
  async function enter(e) {
    e.preventDefault()
    wait(true)
    try {
      const form = Object.fromEntries(new FormData(e.target))
      await api('session', 'POST', { ...form, pub: await generate() })
      location.reload()
    } catch (err) {
      set(err.message)
      wait(false)
    }
  }
  return (
    <main className="welcome">
      <section className="scene">
        <Brand />
        <div className="slogan">
          <h1>
            Real conversations.
            <br />
            <em>Hidden identities.</em>
          </h1>
          <p>
            Meet people, share ideas, and start a room about anything you like.
          </p>
        </div>
      </section>
      <section className="door">
        {theme}
        <form onSubmit={enter}>
          <div className="emblem">
            <MessageCircle />
          </div>
          <h2>
            {inviteFromHash() ? 'You’re invited' : 'Welcome to Blur Talk'}
          </h2>
          <p>
            {inviteFromHash()
              ? 'Enter Blur Talk to join a private room with a generated alias.'
              : 'Join the global lounge, create a public or private room, or message someone directly.'}
          </p>
          {!info.mock && (
            <label>
              One-time access code
              <input name="voucher" required autoComplete="off" />
            </label>
          )}
          <div className="benefits">
            <span>
              <EyeOff />
              Generated alias and avatar
            </span>
            <span>
              <Clock3 />
              24-hour session on this browser
            </span>
          </div>
          <button disabled={busy} className="primary enter">
            {busy ? 'Joining…' : 'Enter Blur Talk'}
            <ArrowRight />
          </button>
          {error && <p role="alert">{error}</p>}
          <small>
            By joining, you agree to our{' '}
            <button type="button" className="link" onClick={() => show(true)}>
              community guidelines
            </button>
            .
          </small>
        </form>
      </section>
      {rules && (
        <Modal title="Community guidelines" close={() => show(false)}>
          <p>
            Respect others. No harassment, spam, impersonation or sharing
            personal information. Report unsafe messages. Moderators can remove
            room posts.
          </p>
          <Privacy />
        </Modal>
      )}
    </main>
  )
}
function Privacy() {
  return (
    <p>
      Public posts are visible to everyone. New private rooms encrypt text,
      files and filenames on your device. Direct messages encrypt text only. The
      service sees room names, membership, timing, sizes and direct-message
      files. Use a unique, hard-to-guess password and share invitations
      privately. Losing browser storage can end access.
    </p>
  )
}
function Directory({ start }) {
  const [q, search] = useState(''),
    [page, go] = useState(0),
    [people, set] = useState(null),
    [error, fail] = useState('')
  useEffect(() => {
    let live = true
    const load = () =>
      api('members?q=' + encodeURIComponent(q) + '&page=' + page)
        .then((v) => {
          if (live) {
            set(v)
            fail('')
          }
        })
        .catch((e) => {
          if (live) fail(e.message)
        })
    const t = setTimeout(load, 150),
      i = setInterval(load, 20000)
    return () => {
      clearTimeout(t)
      clearInterval(i)
      live = false
    }
  }, [q, page])
  return (
    <>
      <label className="lookup">
        <Search />
        <input
          aria-label="Find members"
          placeholder="Find a pseudonym"
          value={q}
          onChange={(e) => {
            go(0)
            search(e.target.value.replace(/[^a-z0-9]/gi, '').slice(0, 40))
          }}
        />
      </label>
      <div className="people">
        {error ||
          (!people
            ? 'Loading…'
            : people.length === 0
              ? 'No members found'
              : people.map((p) => (
                  <button key={p.id} onClick={() => start(p.id)}>
                    <Avatar name={p.alias} />
                    <div className="clip">
                      {p.alias}
                      <small>{p.online ? 'Online' : 'Offline'}</small>
                    </div>
                  </button>
                )))}
        <div className="line">
          {page > 0 && <button onClick={() => go(page - 1)}>Previous</button>}
          {people?.length === 30 && (
            <button onClick={() => go(page + 1)}>Next</button>
          )}
        </div>
      </div>
    </>
  )
}
function Chat({ info, theme }) {
  const { user, maxFile } = info

  const [initialCode, setInitialCode] = useState('')
  useEffect(() => {
    function followInvite() {
      const code = inviteFromHash()
      if (!code) return
      history.replaceState(null, '', location.pathname + location.search)
      setInitialCode(code)
      panel('Join room')
    }
    followInvite()
    window.addEventListener('hashchange', followInvite)
    return () => window.removeEventListener('hashchange', followInvite)
  }, [])
  const [active, set] = useState('global'),
    [menu, show] = useState(false),
    [modal, panel] = useState(''),
    [toast, note] = useState(''),
    [reports, list] = useState([])
  const end = useRef(),
    timer = useRef(),
    scroll = useRef(),
    stick = useRef(true)
  function notice(v) {
    note(v)
    clearTimeout(timer.current)
    timer.current = setTimeout(() => note(''), 4500)
  }
  function open(id) {
    set(id)
    show(false)
    panel('')
    stick.current = true
  }
  const chat = useSocket(user, active, open, notice, info.roomSalt)
  const { room, rooms, online, status, call, composer, refresh } = chat
  async function createRoom(name, visibility, password) {
    const group = await chat.enterRoom('createRoom', {
      name,
      visibility,
      password,
    })
    if (group.restricted) panel('Invite people')
  }
  const messages = chat.messages.filter((m) => m.room === active)
  const dm = room?.peer
  const groups = [
    ['global', 'Community'],
    ['room', 'Rooms'],
    ['dm', 'Direct messages'],
  ]
  const items = rooms.filter((c) => c.unread)
  useEffect(() => {
    if (stick.current) end.current?.scrollIntoView({ block: 'end' })
  }, [messages.at(-1)?.id, active, menu])
  const run = (fn) => async () => {
    try {
      await fn()
    } catch (e) {
      notice(e.message)
    }
  }
  const start = (id) =>
    run(async () => {
      let d =
        rooms.find((c) => c.peer === id) || (await call('dialog', { peer: id }))
      await refresh()
      open(d.id)
    })()
  const block = (id) =>
    run(async () => {
      if (confirm('Block this alias for the rest of your session?')) {
        await api('block/' + id, 'POST')
        location.reload()
      }
    })()
  const remove = (m) =>
    run(async () => {
      if (confirm('Delete this message for everyone?')) {
        if (m.room === 'private') await api('reports/' + m.id, 'DELETE')
        else await call('delete', { room: m.room, id: m.id })
        panel('')
      }
    })
  const channels = (c) => (
    <button
      key={c.id}
      className={'nav ' + (active === c.id ? 'selected' : '')}
      onClick={() => open(c.id)}
    >
      {c.peer ? (
        <Avatar name={c.name} />
      ) : c.restricted ? (
        <LockKeyhole aria-label="Private room" />
      ) : c.kind === 'global' ? (
        <Globe2 />
      ) : (
        <Hash />
      )}
      <span className="clip">{c.name}</span>
      {!!c.unread && <b>{c.unread >= 100 ? '99+' : c.unread}</b>}
    </button>
  )
  const directory = <Directory start={start} />
  return (
    <main className={'workspace ' + (menu ? 'menu' : '')}>
      <aside>
        <header>
          <Brand />
          <button
            aria-label="Notifications"
            onClick={() => panel('Notifications')}
          >
            <Bell />
            {!!items.length && <b>{items.length}</b>}
          </button>
        </header>
        <button className="members" onClick={() => panel('Members')}>
          <Users />
          Members
        </button>
        <nav>
          {groups.map(([key, label]) => {
            const group = rooms
              .filter((c) => c.kind === key)
              .sort((a, b) =>
                key === 'dm' ? (b.latest || 0) - (a.latest || 0) : 0,
              )
            return (
              <section key={key}>
                <h3>
                  {label}
                  {key === 'dm' && (
                    <button
                      aria-label="New conversation"
                      onClick={() => panel('Members')}
                    >
                      <Plus />
                    </button>
                  )}
                </h3>
                {key === 'room' && (
                  <button
                    className="nav new-room"
                    onClick={() => panel('Create room')}
                  >
                    <Plus />
                    Create room
                  </button>
                )}
                {key === 'room' && (
                  <button
                    className="nav"
                    onClick={() => {
                      setInitialCode('')
                      panel('Join room')
                    }}
                  >
                    <KeyRound />
                    Join room
                  </button>
                )}
                {group.map(channels)}
                {key === 'dm' && !group.length && (
                  <button className="link" onClick={() => panel('Members')}>
                    Start a conversation
                  </button>
                )}
              </section>
            )
          })}
        </nav>
        <footer>
          <Avatar name={user.alias} />
          <div className="clip">
            {user.alias}
            <small>{online ? 'Online' : 'Offline'}</small>
          </div>
          <button aria-label="Settings" onClick={() => panel('Settings')}>
            <Settings />
          </button>
        </footer>
      </aside>
      <section className="chat">
        <header>
          <button
            className="back"
            aria-label="Back to conversations"
            onClick={() => {
              set(null)
              show(true)
            }}
          >
            <ArrowLeft />
          </button>
          {dm ? (
            <Avatar name={room.name} />
          ) : (
            <i>
              {room?.restricted ? (
                <LockKeyhole />
              ) : room?.kind === 'global' ? (
                <Globe2 />
              ) : (
                <Hash />
              )}
            </i>
          )}
          <div className="clip">
            <strong>{room?.name || 'Blur Talk'}</strong>
            <small>
              {dm
                ? (room.online ? 'Online' : 'Offline') + ' · Private'
                : room?.kind === 'room'
                  ? (room.restricted ? 'Private' : 'Public') +
                    ' · Ends ' +
                    new Date(room.expires).toLocaleString([], {
                      weekday: 'short',
                      hour: 'numeric',
                      minute: '2-digit',
                    })
                  : room?.scope || 'Connecting…'}
            </small>
          </div>
          {room?.vault && room.owner && (
            <button
              className="invite-people"
              aria-label="Invite people"
              title="Invite people"
              onClick={() => panel('Invite people')}
            >
              <UserPlus />
              <span>Invite</span>
            </button>
          )}
          {dm && (
            <button aria-label="Block member" onClick={() => block(dm)}>
              <Ban />
            </button>
          )}
          <button
            className="members"
            aria-label="Members"
            onClick={() => panel('Members')}
          >
            <Users />
          </button>
          {theme}
        </header>
        {!online && <div role="status">Offline · Reconnecting…</div>}
        <div
          className="thread"
          ref={scroll}
          onScroll={(e) => {
            const el = e.currentTarget
            stick.current =
              el.scrollHeight - el.scrollTop - el.clientHeight < 80
          }}
        >
          {status ? (
            <div className="empty">
              {status}
              {online && <button onClick={chat.reload}>Retry</button>}
            </div>
          ) : !messages.length ? (
            <div className="empty">
              <div className="illustration">
                <MessageCircle />
                <MessageCircle />
              </div>
              <h2>
                {dm ? 'A private conversation' : 'Welcome to ' + room?.name}
              </h2>
              <p>
                {dm
                  ? 'Say hello to ' +
                    room.name +
                    '. Text is encrypted in your browser.'
                  : 'Start the conversation. Keep it friendly and leave personal details out.'}
              </p>
            </div>
          ) : (
            <>
              {chat.more && (
                <button
                  className="link earlier"
                  onClick={() => {
                    stick.current = false
                    chat.history(messages[0].id)
                  }}
                >
                  Earlier messages
                </button>
              )}
              {messages.map((m) => {
                const own = m.sender === user.id,
                  parent = messages.find((x) => x.id === m.reply)
                return (
                  <article key={m.id}>
                    <Avatar name={m.alias} />
                    <div>
                      <div className="meta">
                        <button
                          disabled={own || !!dm}
                          onClick={() => start(m.sender)}
                        >
                          {m.alias}
                        </button>
                        {own && <b>You</b>}
                        <time title={new Date(m.sent).toLocaleString()}>
                          {new Date(m.sent).toLocaleTimeString([], {
                            hour: '2-digit',
                            minute: '2-digit',
                          })}
                        </time>
                        {own &&
                          (dm && room.seen >= m.id ? (
                            <CheckCheck aria-label="Read" />
                          ) : (
                            <Check aria-label="Sent" />
                          ))}
                      </div>
                      {m.reply && (
                        <blockquote className="clip">
                          {parent
                            ? parent.alias +
                              ' · ' +
                              (parent.body || 'Attachment')
                            : 'Earlier message'}
                        </blockquote>
                      )}
                      <div className="body">{m.body}</div>
                      <Files files={m.files} />
                      <div className="actions">
                        <button
                          aria-label="Reply"
                          onClick={() => {
                            composer.update({ reply: m })
                            document.querySelector('textarea')?.focus()
                          }}
                        >
                          <Reply />
                        </button>
                        {!own && (
                          <>
                            <button
                              aria-label="Report"
                              onClick={() => panel(m)}
                            >
                              <Flag />
                            </button>
                            {!dm && (
                              <button
                                aria-label="Block"
                                onClick={() => block(m.sender)}
                              >
                                <Ban />
                              </button>
                            )}
                          </>
                        )}
                        {(own || (user.moderator && !dm)) && (
                          <button aria-label="Delete" onClick={remove(m)}>
                            <Trash2 />
                          </button>
                        )}
                      </div>
                    </div>
                  </article>
                )
              })}
              {messages.length >= 160 && (
                <button
                  className="link"
                  onClick={() => {
                    stick.current = true
                    chat.reload()
                  }}
                >
                  Back to latest
                </button>
              )}
            </>
          )}
          <div ref={end} />
        </div>
        <div className="hint">
          {chat.typing ? (
            chat.typing + ' is typing…'
          ) : dm ? (
            <>
              <LockKeyhole />
              Text encrypted · Files visible to service · Ends{' '}
              {new Date(room.expires).toLocaleTimeString()}
            </>
          ) : (
            <>
              {room?.vault ? <LockKeyhole /> : <ShieldCheck />}
              {room?.restricted
                ? room.vault
                  ? 'End-to-end encrypted · Files are unscanned'
                  : 'Older room · Read only · Previously unencrypted'
                : 'Use your alias. Keep personal details private.'}
            </>
          )}
        </div>
        {room && (!room.restricted || room.vault) && (
          <Composer key={active} {...composer} maxFile={maxFile} />
        )}
      </section>
      <aside className="directory">
        <header>
          <Users />
          Members
        </header>
        {directory}
      </aside>
      {modal && (
        <Modal
          key={typeof modal === 'string' ? modal : 'report'}
          title={typeof modal === 'string' ? modal : 'Report message'}
          close={() => panel('')}
        >
          {modal === 'Create room' ? (
            <RoomForm create={createRoom} />
          ) : modal === 'Join room' ? (
            <RoomForm
              key={initialCode}
              initialCode={initialCode}
              join={(data) => chat.enterRoom('joinRoom', data)}
            />
          ) : modal === 'Invite people' ? (
            room?.restricted && room.owner ? (
              <Invite room={room} user={user} renew={chat.replacePassword} />
            ) : (
              <p>Room unavailable.</p>
            )
          ) : modal === 'Members' ? (
            directory
          ) : modal === 'Notifications' ? (
            items.length ? (
              items.map(channels)
            ) : (
              <p>You’re all caught up.</p>
            )
          ) : modal === 'Settings' ? (
            <>
              <p>
                {user.alias} · Session ends{' '}
                {new Date(user.expires).toLocaleString()}
              </p>
              <Privacy />
              <p>
                {maxFile
                  ? `Up to four files, ${Math.round(maxFile / 1048576)} MB each. Check filenames and metadata before sharing.`
                  : 'File uploads are disabled on this server.'}
              </p>
              {user.moderator && (
                <button
                  onClick={run(async () => {
                    list(await api('reports'))
                    panel('Moderation')
                  })}
                >
                  Review reports
                </button>
              )}
              <button
                onClick={run(async () => {
                  if (
                    confirm(
                      'End this session and expire all your private conversations?',
                    )
                  ) {
                    await api('session', 'DELETE')
                    await forget()
                    location.reload()
                  }
                })}
              >
                End session
              </button>
            </>
          ) : modal === 'Moderation' ? (
            reports.map((m, i) => (
              <p key={i}>
                {m.reason} · {m.alias} · {m.body}
                <button onClick={remove(m)}>Remove</button>
              </p>
            ))
          ) : (
            <>
              <p>
                Report {modal.alias}. Only the alias, reason and message ID are
                shared for private reports.
              </p>
              {['Spam', 'Harassment', 'Unsafe content'].map((reason) => (
                <button
                  key={reason}
                  onClick={run(async () => {
                    await call('report', { room: active, id: modal.id, reason })
                    panel('')
                    notice('Report recorded')
                  })}
                >
                  {reason}
                </button>
              ))}
            </>
          )}
          {toast && <p role="status">{toast}</p>}
        </Modal>
      )}
      {!modal && toast && (
        <div className="toast" role="status">
          {toast}
        </div>
      )}
    </main>
  )
}
export default function App() {
  const [info, set] = useState(),
    [failed, fail] = useState(false),
    [dark, toggle] = useState(() => {
      try {
        return localStorage.chat_theme === 'dark'
      } catch {
        return false
      }
    })
  useEffect(() => {
    document.documentElement.dataset.theme = dark ? 'dark' : 'light'
    try {
      localStorage.chat_theme = dark ? 'dark' : 'light'
    } catch {}
  }, [dark])
  useEffect(() => {
    api('session')
      .then((value) => {
        if (!value.user) forget()
        else keyStore().catch(() => {})
        set(value)
      })
      .catch(() => fail(true))
  }, [])
  const theme = (
    <button
      className="theme"
      aria-label="Toggle theme"
      onClick={() => toggle(!dark)}
    >
      {dark ? <Sun /> : <Moon />}
    </button>
  )
  if (!info)
    return (
      <div className="empty">
        {failed ? (
          <button onClick={() => location.reload()}>
            Offline or service unavailable · Retry
          </button>
        ) : (
          'Connecting to Blur Talk…'
        )}
      </div>
    )
  return info.user ? (
    <Chat info={info} theme={theme} />
  ) : (
    <Join info={info} theme={theme} />
  )
}
