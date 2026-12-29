import React, { useState, useEffect } from 'react'
import { ArrowRight, Copy, Globe2, LockKeyhole, RefreshCw } from 'lucide-react'
import { roomSecret, validatePassword } from '../utils/roomCrypto'

export function inviteFromHash() {
  return location.hash.startsWith('#invite=') ? location.hash.slice(8, 88) : ''
}
function fromLink(value) {
  try {
    const url = new URL(value.trim())
    if (
      url.origin === location.origin &&
      /^#invite=[A-Za-z0-9_-]{43}$/.test(url.hash)
    )
      return url.hash.slice(8)
  } catch {}
  throw Error('Paste an active Blur Talk invitation from this site.')
}
function PasswordFields() {
  return (
    <>
      <label>
        Room password
        <input
          name="password"
          type="password"
          autoComplete="new-password"
          required
          minLength={12}
          maxLength={128}
          placeholder="At least 12 characters"
        />
      </label>
      <small>
        Choose a unique passphrase. Anyone with it can read the room’s history.
      </small>
      <label>
        Confirm password
        <input
          name="confirm"
          type="password"
          autoComplete="new-password"
          required
          maxLength={128}
        />
      </label>
    </>
  )
}
function confirmed(data) {
  const password = data.get('password')
  validatePassword(password)
  if (password !== data.get('confirm')) throw Error('Passwords do not match.')
  return password
}
function Options({ options, value, onChange, title }) {
  return (
    <fieldset className="visibility">
      <legend>{title}</legend>
      {options.map(([type, label, Icon]) => (
        <label key={type}>
          <input
            type="radio"
            name="choice"
            value={type}
            checked={value === type}
            onChange={() => onChange(type)}
          />
          <Icon />
          {label}
        </label>
      ))}
    </fieldset>
  )
}

export function RoomForm({ create, join, initialCode }) {
  const [busy, setBusy] = useState(false)
  const [error, setError] = useState('')
  const [choice, choose] = useState(
    create ? 'public' : initialCode ? 'link' : 'password',
  )
  async function submit(e) {
    e.preventDefault()
    const data = new FormData(e.currentTarget)
    setBusy(true)
    try {
      if (create)
        await create(
          data.get('name'),
          choice,
          choice === 'private' ? confirmed(data) : undefined,
        )
      else
        await join({
          method: choice,
          secret:
            choice === 'password'
              ? data.get('password')
              : fromLink(data.get('link')),
        })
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
          <Options
            options={[
              ['public', 'Public', Globe2],
              ['private', 'Private', LockKeyhole],
            ]}
            value={choice}
            onChange={choose}
            title="Who can join?"
          />
          {choice === 'private' && <PasswordFields />}
          <p>
            {choice === 'public'
              ? 'Everyone can see this room and its messages.'
              : 'Messages and files are end-to-end encrypted. Share your password or a separate invite link privately.'}{' '}
            The room closes after 24 hours.
          </p>
        </>
      ) : (
        <>
          <Options
            options={[
              ['password', 'Password', LockKeyhole],
              ['link', 'Invite link', Globe2],
            ]}
            value={choice}
            onChange={choose}
            title="Join a private room"
          />
          {choice === 'link' ? (
            <label>
              Room invite link
              <input
                key="link"
                required
                name="link"
                type="password"
                autoComplete="off"
                maxLength={512}
                defaultValue={
                  initialCode ? location.origin + '/#invite=' + initialCode : ''
                }
                placeholder="Paste your invite link"
              />
            </label>
          ) : (
            <label>
              Room password
              <input
                key="password"
                autoFocus
                required
                type="password"
                name="password"
                autoComplete="off"
                maxLength={128}
                placeholder="Enter the creator’s password"
              />
            </label>
          )}
          <p>
            Your browser unlocks the room history. Other members see your alias
            when you post or type.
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

export function Invite({ room, user, renew }) {
  const [link, setLink] = useState('')
  const [status, setStatus] = useState('')
  const [changing, change] = useState(false)
  const [busy, setBusy] = useState(false)
  useEffect(() => {
    roomSecret(user, room)
      .then((record) => setLink(record.link || ''))
      .catch((e) => setStatus(e.message))
  }, [room.id, user.id])
  async function copy(input) {
    try {
      await navigator.clipboard.writeText(input.value)
      setStatus('Invite link copied')
    } catch {
      input.focus()
      input.select()
      setStatus('Copy the selected link using your device’s copy command.')
    }
  }
  async function replace(e) {
    e.preventDefault()
    setBusy(true)
    try {
      const password = confirmed(new FormData(e.currentTarget))
      setLink(await renew(password))
      change(false)
      setStatus('New password and link ready.')
    } catch (e) {
      setStatus(e.message)
    } finally {
      setBusy(false)
    }
  }
  return (
    <div className="invite">
      {changing ? (
        <form className="room-form" onSubmit={replace}>
          <PasswordFields />
          <p>
            The old password and link will stop admitting new members. Everyone
            already in the room keeps access.
          </p>
          <button disabled={busy} className="primary enter">
            Replace password and link
          </button>
          <button
            type="button"
            onClick={() => {
              change(false)
              setStatus('')
            }}
          >
            Cancel
          </button>
        </form>
      ) : (
        <>
          <p>
            <strong>{room.name}</strong> · Share the password you chose or this
            link. Either one unlocks all messages and files until{' '}
            {new Date(room.expires).toLocaleString()}.
          </p>
          {link ? (
            <>
              <label htmlFor="invite-link">Invite link</label>
              <div className="invite-field">
                <input
                  id="invite-link"
                  readOnly
                  value={location.origin + '/#invite=' + link}
                  onFocus={(e) => e.target.select()}
                />
                <button
                  type="button"
                  aria-label="Copy invite link"
                  onClick={(e) => copy(e.currentTarget.previousElementSibling)}
                >
                  <Copy />
                </button>
              </div>
            </>
          ) : (
            <small>
              Change the password to issue a new link on this device.
            </small>
          )}
          <p>
            Blur Talk can’t show your password again. Keep it somewhere safe.
          </p>
          <button
            className="link"
            onClick={() => {
              change(true)
              setStatus('')
            }}
          >
            <RefreshCw />
            Change password
          </button>
        </>
      )}
      <small aria-live="polite">{status}</small>
    </div>
  )
}
