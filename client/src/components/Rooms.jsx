import React, { useState } from 'react'
import { ArrowRight, Copy, Globe2, LockKeyhole, RefreshCw } from 'lucide-react'

export function inviteFromHash() {
  return location.hash.startsWith('#invite=') ? location.hash.slice(8, 88) : ''
}

function parseInvite(value) {
  const raw = value.trim()
  if (!raw.includes('/')) return raw
  let url
  try {
    url = new URL(raw)
  } catch {}
  if (url?.origin !== location.origin || !url.hash.startsWith('#invite='))
    throw Error(
      'Paste a Blur Talk invite link from this site or use a room code.',
    )
  return url.hash.slice(8)
}

export function RoomForm({ create, join, initialCode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [visibility, choose] = useState('public')
  async function submit(e) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    try {
      if (create) await create(data.get('name'), visibility)
      else await join(parseInvite(data.get('code')))
    } catch (err) {
      setError(err.message)
      setBusy(false)
    }
  }
  return (
    <form className="room-form" onSubmit={submit}>
      {create ? (
        <>
          <label>
            Room name
            <input
              autoFocus
              required
              name="name"
              maxLength={40}
              autoComplete="off"
              placeholder="e.g. Book club"
            />
          </label>
          <fieldset className="visibility">
            <legend>Who can join?</legend>
            {['public', 'private'].map((type) => (
              <label key={type}>
                <input
                  type="radio"
                  name="visibility"
                  value={type}
                  checked={visibility === type}
                  onChange={() => choose(type)}
                />
                {type === 'public' ? (
                  <>
                    <Globe2 />
                    Public
                  </>
                ) : (
                  <>
                    <LockKeyhole />
                    Private
                  </>
                )}
              </label>
            ))}
          </fieldset>
          <p>
            {visibility === 'public'
              ? 'Everyone can see this room and its messages.'
              : 'Hidden from the public list. Anyone with your code or invite link can join and read earlier messages.'}{' '}
            The room closes after 24 hours.
          </p>
        </>
      ) : (
        <>
          <label>
            Room code or invite link
            <input
              autoFocus
              required
              name="code"
              autoComplete="off"
              spellCheck={false}
              maxLength={512}
              defaultValue={initialCode}
              placeholder="Paste a code or link"
            />
          </label>
          <p>
            Join with your current alias. Other members will see it when you
            post or type.
          </p>
        </>
      )}
      {error && <p role="alert">{error}</p>}
      <button className="primary enter" disabled={busy}>
        {busy ? 'Please wait…' : create ? 'Create room' : 'Join room'}
        <ArrowRight />
      </button>
    </form>
  )
}

export function Invite({ room, code, renew }) {
  const [status, setStatus] = useState('')
  const [busy, setBusy] = useState(false)
  async function copy(label, value, input) {
    try {
      await navigator.clipboard.writeText(value)
      setStatus(label + ' copied')
    } catch {
      input.focus()
      input.select()
      setStatus('Copy the selected text using your device’s copy command.')
    }
  }
  async function replace() {
    if (
      !confirm(
        'Replace the code and link? Old invites will stop working. Current members will keep access.',
      )
    )
      return
    setBusy(true)
    try {
      await renew()
      setStatus('New code and link ready.')
    } catch (e) {
      setStatus(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="invite">
      <p>
        <strong>{room.name}</strong> · Anyone with either invite can join until{' '}
        {new Date(room.expires).toLocaleString()} and read the full room
        history.
      </p>
      {code ? (
        [
          ['Room code', code.match(/.{4}/g).join('-')],
          ['Invite link', location.origin + '/#invite=' + code],
        ].map(([label, value]) => (
          <div key={label}>
            <label htmlFor={label.replace(' ', '-')}>{label}</label>
            <div className="invite-field">
              <input
                id={label.replace(' ', '-')}
                readOnly
                value={value}
                onFocus={(e) => e.target.select()}
              />
              <button
                type="button"
                aria-label={'Copy ' + label.toLowerCase()}
                onClick={(e) =>
                  copy(label, value, e.currentTarget.previousElementSibling)
                }
              >
                <Copy />
              </button>
            </div>
          </div>
        ))
      ) : (
        <p>
          This tab no longer has the original code. Replace the invite to share
          a new one.
        </p>
      )}
      <small aria-live="polite">{status}</small>
      <button className="link" disabled={busy} onClick={replace}>
        <RefreshCw />
        Replace invite
      </button>
    </div>
  )
}
