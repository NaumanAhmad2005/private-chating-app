import { sealFile } from '../utils/roomCrypto'
import React, { useRef, useState } from 'react'
import {
  Paperclip,
  SendHorizontal,
  Smile,
  X,
  RotateCw,
  Download,
  FileText,
} from 'lucide-react'
export const size = (n) =>
  n < 1048576 ? Math.ceil(n / 1024) + ' KB' : (n / 1048576).toFixed(1) + ' MB'
function SealedFile({ file }) {
  const [status, setStatus] = useState('')
  async function download() {
    if (
      !confirm(
        'This encrypted attachment could not be malware-scanned. Download only if you trust the sender.',
      )
    )
      return
    setStatus('Decrypting…')
    try {
      const url = URL.createObjectURL(await file.unlock())
      const a = document.createElement('a')
      a.href = url
      a.download = file.name
      a.click()
      setTimeout(() => URL.revokeObjectURL(url), 30000)
      setStatus('')
    } catch {
      setStatus('Unable to verify or download file. Try again.')
    }
  }
  return (
    <button onClick={download} disabled={status === 'Decrypting…'}>
      <FileText />
      <span>
        {file.name}
        <small>{status || size(file.bytes) + ' · Encrypted'}</small>
      </span>
      <Download size={16} />
    </button>
  )
}
const formats = {
  png: 'image/png',
  jpg: 'image/jpeg',
  jpeg: 'image/jpeg',
  gif: 'image/gif',
  webp: 'image/webp',
}
function previewType(file) {
  const ext = /\.(png|jpe?g|gif|webp)$/i.exec(file.name)?.[1].toLowerCase()
  const type = formats[ext]
  return type && (file.unlock || file.mime === type) ? type : null
}

export function Files({ files }) {
  return files.map((f) => {
    const type = previewType(f)
    return (
      <div key={f.id} className={type ? 'file picture' : 'file'}>
        {type && <Preview file={f} type={type} />}
        {f.unlock ? (
          <SealedFile file={f} />
        ) : (
          <a
            href={'/api/files/' + f.id}
            download={f.name}
            onClick={(event) => {
              if (
                f.unscanned &&
                !confirm(
                  'This file has not been scanned for malware. Download only if you trust the sender.',
                )
              )
                event.preventDefault()
            }}
          >
            {!type && <FileText />}
            <span>
              {f.name}
              <small>
                {size(f.bytes)}
                {f.unscanned && ' · Unscanned'}
              </small>
            </span>
            <Download size={16} />
          </a>
        )}
      </div>
    )
  })
}

// Private filenames come from another member. Check the decrypted bytes too,
// and only ever display a supported raster format inside an image element.
async function rasterURL(file, type, signal) {
  let blob
  if (file.unlock) blob = await file.unlock(signal)
  else {
    const res = await fetch('/api/files/' + file.id, { signal })
    if (!res.ok) throw Error()
    blob = await res.blob()
  }
  const header = String.fromCharCode(
    ...new Uint8Array(await blob.slice(0, 12).arrayBuffer()),
  )
  const valid = {
    'image/png': header.startsWith('\x89PNG\r\n\x1a\n'),
    'image/jpeg': header.startsWith('\xff\xd8\xff'),
    'image/gif': /^GIF8[79]a/.test(header),
    'image/webp': header.startsWith('RIFF') && header.slice(8) === 'WEBP',
  }
  if (!valid[type] || signal.aborted) throw Error()
  return URL.createObjectURL(blob.slice(0, blob.size, type))
}
function Preview({ file, type }) {
  const frame = useRef(),
    dialog = useRef()
  const [src, setSrc] = useState()
  const [expanded, expand] = useState(false)
  React.useEffect(() => {
    const controller = new AbortController()
    let url
    const observer = new IntersectionObserver(
      ([entry]) => {
        if (!entry.isIntersecting) return
        observer.disconnect()
        rasterURL(file, type, controller.signal)
          .then((href) => {
            if (controller.signal.aborted) return URL.revokeObjectURL(href)
            url = href
            setSrc(href)
          })
          .catch(() => {
            if (!controller.signal.aborted) setSrc(null)
          })
      },
      { rootMargin: '300px' },
    )
    observer.observe(frame.current)
    return () => {
      observer.disconnect()
      controller.abort()
      if (url) URL.revokeObjectURL(url)
    }
  }, [file.id, type])
  return (
    <>
      <div className="photo-frame" ref={frame}>
        {src ? (
          <button
            className="photo"
            aria-label={'Enlarge ' + file.name}
            onClick={() => {
              expand(true)
              dialog.current.showModal()
            }}
          >
            <img
              src={src}
              alt={file.name}
              decoding="async"
              onError={() => setSrc(null)}
            />
          </button>
        ) : (
          <small>
            {src === null ? 'Preview unavailable' : 'Loading image…'}
          </small>
        )}
      </div>
      <dialog
        className="photo-viewer"
        ref={dialog}
        aria-label="Image preview"
        onClose={() => expand(false)}
        onClick={(e) => {
          if (e.target === dialog.current) dialog.current.close()
        }}
      >
        <header>
          <strong className="clip">{file.name}</strong>
          <button
            aria-label="Close preview"
            onClick={() => dialog.current.close()}
          >
            <X />
          </button>
        </header>
        {expanded && src && <img src={src} alt={file.name} />}
      </dialog>
    </>
  )
}
export function Composer({
  user,
  room,
  draft,
  update,
  send,
  typing,
  maxFile,
  disabled,
}) {
  const input = useRef(),
    picker = useRef()
  const [emoji, toggle] = useState(false)
  async function upload(item) {
    const { file } = item
    if (!file.size || file.size + (room.restricted ? 28 : 0) > maxFile) {
      item.error = 'Size limit ' + size(maxFile)
      update()
      return
    }
    const xhr = (item.xhr = new XMLHttpRequest())
    item.error = null
    item.percent = 0
    let payload = file
    if (room.restricted) {
      try {
        if (!room.vault) throw Error('Read-only room')
        const { blob, tag } = await sealFile(user, room, file)
        if (item.cancelled) return
        item.tag = tag
        payload = blob
      } catch (err) {
        item.error = err.message
        update()
        return
      }
    }
    xhr.open(
      'POST',
      '/api/files?room=' +
        room.id +
        '&name=' +
        encodeURIComponent(room.restricted ? 'encrypted.bin' : file.name),
    )
    xhr.responseType = 'json'
    xhr.timeout = 100000
    xhr.upload.onprogress = (e) => {
      item.percent = Math.round((e.loaded / payload.size) * 100)
      update()
    }
    xhr.onloadend = () => {
      if (xhr.status === 200) item.id = xhr.response.id
      else item.error = xhr.response?.error || 'Upload failed'
      update()
    }
    xhr.send(payload)
  }
  function add(list) {
    if (list.length + draft.files.length > 4) {
      draft.error = 'Choose up to four files'
      update()
      return
    }
    draft.error = ''
    draft.nonce = null
    for (const file of list) {
      const item = { file }
      draft.files.push(item)
      upload(item)
    }
    update()
  }
  function submit() {
    if (
      !disabled &&
      !draft.busy &&
      draft.files.every((f) => f.id) &&
      (draft.text.trim() || draft.files.length)
    ) {
      toggle(false)
      send()
      input.current.focus({ preventScroll: true })
    }
  }
  return (
    <div
      className="compose"
      onDragOver={(e) => e.preventDefault()}
      onDrop={(e) => {
        e.preventDefault()
        if (maxFile && !draft.busy) add(e.dataTransfer.files)
      }}
    >
      {draft.reply && (
        <div className="line">
          <small className="clip">
            Replying to {draft.reply.alias} · {draft.reply.body || 'Attachment'}
          </small>
          <button
            aria-label="Cancel reply"
            onClick={() => update({ reply: null })}
          >
            <X />
          </button>
        </div>
      )}
      {draft.files.map((item, i) => (
        <div className="line" key={i}>
          <span className="clip">{item.file.name}</span>
          <small>
            {size(item.file.size)} ·{' '}
            {item.error || (item.id ? 'Ready' : item.percent + '%')}
          </small>
          {item.error && (
            <button aria-label="Retry upload" onClick={() => upload(item)}>
              <RotateCw />
            </button>
          )}
          <button
            disabled={draft.busy}
            aria-label="Remove file"
            onClick={() => {
              item.cancelled = true
              item.xhr?.abort()
              draft.files.splice(i, 1)
              update({ nonce: null })
            }}
          >
            <X />
          </button>
        </div>
      ))}
      {draft.error && (
        <p role="alert">
          {draft.error} <button onClick={submit}>Retry send</button>
        </p>
      )}
      {emoji && (
        <div>
          {Array.from('😀😂😍😊😎🥹😮🙌👏👍🔥🎉💜').map((x) => (
            <button
              key={x}
              onClick={() => {
                update({ text: (draft.text + x).slice(0, 3000) })
                toggle(false)
                input.current.focus({ preventScroll: true })
              }}
            >
              {x}
            </button>
          ))}
        </div>
      )}
      <div className="entry">
        <input
          hidden
          type="file"
          ref={picker}
          multiple
          onChange={(e) => {
            add(e.target.files)
            e.target.value = ''
          }}
        />
        <button
          disabled={!maxFile || draft.busy}
          title={maxFile ? 'Attach files' : 'Uploads disabled on this server'}
          aria-label="Attach files"
          onClick={() => picker.current.click()}
        >
          <Paperclip />
        </button>
        <textarea
          rows="1"
          ref={input}
          aria-busy={draft.busy}
          aria-label="Message"
          placeholder={room.peer ? 'Message…' : 'Message ' + room.name}
          value={draft.text}
          maxLength={3000}
          onChange={(e) => {
            if (draft.busy) return
            update({ text: e.target.value })
            typing()
          }}
          onKeyDown={(e) => {
            if (
              e.key === 'Enter' &&
              !e.shiftKey &&
              !e.nativeEvent.isComposing
            ) {
              e.preventDefault()
              submit()
            }
          }}
        />
        <button
          disabled={draft.busy}
          aria-label="Emoji"
          onClick={() => toggle(!emoji)}
        >
          <Smile />
        </button>
        <button
          className="primary"
          onMouseDown={(event) => event.preventDefault()}
          aria-label="Send"
          disabled={
            disabled ||
            draft.busy ||
            draft.files.some((f) => !f.id) ||
            (!draft.text.trim() && !draft.files.length)
          }
          onClick={submit}
        >
          <SendHorizontal />
        </button>
      </div>
    </div>
  )
}
