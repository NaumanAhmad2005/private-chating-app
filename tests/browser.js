import { readFile } from 'node:fs/promises'
import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { origin } from './client.js'
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
const photo = {
  name: 'photo.png',
  mimeType: 'image/png',
  buffer: await readFile('client/public/logo-192.png'),
}
async function preview(page) {
  const button = page.getByRole('button', { name: 'Enlarge photo.png' })
  await button.waitFor()
  await button.locator('img').evaluate((img) => img.decode())
  assert.equal(
    await button.locator('img').evaluate((img) => img.naturalWidth),
    192,
  )
  await button.click()
  const viewer = page.getByRole('dialog', { name: 'Image preview' })
  await viewer.locator('img').evaluate((img) => img.decode())
  await viewer.getByLabel('Close preview').click()
  await viewer.waitFor({ state: 'hidden' })
}
async function layout(p, width, height, label) {
  await p.setViewportSize({ width, height })
  await p.waitForTimeout(200)
  await p.screenshot({ path: 'test-results/' + label + width + '.png' })
  assert(
    await p.evaluate(
      () =>
        document.documentElement.scrollWidth <= innerWidth &&
        [...document.querySelectorAll('main,.chat,.welcome,.entry')].every(
          (el) => el.scrollWidth <= el.clientWidth + 1,
        ),
    ),
  )
}
async function member(width) {
  const p = await browser.newPage({ viewport: { width, height: 800 } })
  p.setDefaultTimeout(6000)
  p.on('pageerror', (e) => errors.push(e.name))
  await p.goto(origin)
  await p.getByRole('button', { name: 'Enter Blur Talk' }).waitFor()
  assert.equal(await p.locator('select, form input').count(), 0)
  await layout(p, width, 800, 'join')

  await p.getByRole('button', { name: 'Enter Blur Talk' }).click()
  await p.locator('textarea').waitFor()
  return p
}
try {
  const a = await member(1440),
    b = await member(320)
  for (const w of [320, 768, 1280, 1600]) await layout(a, w, 800, 'chat')
  const title = 'Book club ' + Date.now()
  await b.getByLabel('Back to conversations').click()
  await b.getByRole('button', { name: 'Create room' }).click()
  await b.getByLabel('Room name').fill(title)
  await b
    .getByRole('dialog')
    .getByRole('button', { name: 'Create room' })
    .click()
  await b.locator('.chat header').getByText(title).waitFor()
  await a.locator('nav').getByText(title).click()
  const chooser = a.waitForEvent('filechooser')
  await a.getByLabel('Attach files').click()
  await (
    await chooser
  ).setFiles([
    photo,
    {
      name: 'notes.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('hello from desktop'),
    },
  ])
  await a.locator('textarea').fill('Hello room')
  await a.getByLabel('Send', { exact: true }).click()
  await b.getByText('Hello room', { exact: true }).waitFor()
  await preview(b)
  const attachment = b.getByRole('link', { name: /notes.txt/ })
  await attachment.waitFor()
  if (!process.env.SCAN_COMMAND) {
    await attachment.getByText(/Unscanned/).waitFor()
    b.once('dialog', (d) => d.accept())
  }
  const saved = b.waitForEvent('download')
  await attachment.click()
  assert.equal(
    await readFile(await (await saved).path(), 'utf8'),
    'hello from desktop',
  )
  // Simulate a keyboard that shrinks and pans only the visual viewport.
  await b.setViewportSize({ width: 409, height: 744 })
  await b.locator('textarea').focus()
  await b.evaluate(() => {
    Object.defineProperties(visualViewport, {
      height: { configurable: true, value: 350 },
      offsetTop: { configurable: true, value: 100 },
    })
    visualViewport.dispatchEvent(new Event('resize'))
    visualViewport.dispatchEvent(new Event('scroll'))
  })
  await b.locator('textarea').fill('Typing while the keyboard is open')
  await b.waitForFunction(
    () =>
      document.querySelector('.workspace').getBoundingClientRect().top === 100,
  )
  assert(
    await b.evaluate(() => {
      const rect = (sel) => document.querySelector(sel).getBoundingClientRect()
      return (
        window.scrollY === 0 &&
        rect('.chat header').top >= 100 &&
        rect('.compose').bottom <= 450 &&
        rect('textarea').top > rect('.chat header').bottom
      )
    }),
  )
  await b.getByLabel('Send', { exact: true }).click()
  await b
    .getByText('Typing while the keyboard is open', { exact: true })
    .waitFor()
  assert(
    await b
      .locator('textarea')
      .evaluate((el) => document.activeElement === el && window.scrollY === 0),
  )
  await b.reload()
  await b.getByLabel('Back to conversations').click()
  await b.locator('nav').getByText(title).click()
  await b.getByText('Hello room', { exact: true }).waitFor()
  const secretRoom = 'Quiet room ' + Date.now()
  await a.getByRole('button', { name: 'Create room' }).click()
  await a.getByLabel('Room name').fill(secretRoom)
  await a.getByRole('radio', { name: 'Private' }).check()
  const password = crypto.randomUUID()
  await a.getByLabel('Room password', { exact: true }).fill(password)
  await a.getByLabel('Confirm password', { exact: true }).fill(password)
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Create room' })
    .click()
  const link = await a.getByLabel('Invite link', { exact: true }).inputValue()
  assert(link.startsWith(origin + '/#invite='))
  await a.getByRole('button', { name: 'Close', exact: true }).click()
  assert(!link.includes(password))
  await a.locator('input[type=file]').setInputFiles([
    photo,
    { ...photo, name: 'invalid.png', buffer: Buffer.from('<svg></svg>') },
    {
      name: 'private.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('test file contents'),
    },
  ])
  await a.locator('textarea').fill('Invite test')
  await a.getByLabel('Send', { exact: true }).click()
  await a.getByText('Invite test', { exact: true }).waitFor()
  await b.getByLabel('Back to conversations').click()
  assert.equal(await b.locator('nav').getByText(secretRoom).count(), 0)
  await b.getByRole('button', { name: 'Join room' }).click()
  await b.getByLabel('Room password', { exact: true }).fill(crypto.randomUUID())
  await b.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await b.getByText(/Incorrect password/).waitFor()
  await b.getByLabel('Room password', { exact: true }).fill(password)
  await b.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await b.getByText('Invite test', { exact: true }).waitFor()
  await preview(b)
  await b.getByText('Preview unavailable').waitFor()
  assert.equal(await b.locator('.photo img').count(), 1)
  b.once('dialog', (d) => d.accept())
  const download = b.waitForEvent('download')
  await b.getByRole('button', { name: /private.txt/ }).click()
  assert.equal(
    await readFile(await (await download).path(), 'utf8'),
    'test file contents',
  )
  await layout(b, 320, 640, 'group')
  const c = await browser.newPage({ viewport: { width: 390, height: 780 } })
  c.setDefaultTimeout(6000)
  await c.goto(link)
  await c.getByRole('button', { name: 'Enter Blur Talk' }).click()
  await c.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await c.getByText('Invite test', { exact: true }).waitFor()
  assert.equal(c.url(), origin + '/')
  await c.reload()
  await c.getByLabel('Back to conversations').click()
  await c.locator('nav').getByText(secretRoom).click()
  await c.getByText('Invite test', { exact: true }).waitFor()
  await preview(c)
  await c.close()
  await a.getByRole('button', { name: 'Invite people' }).click()
  await a.getByRole('button', { name: 'Change password' }).click()
  const replacement = crypto.randomUUID()
  await a.getByLabel('Room password', { exact: true }).fill(replacement)
  await a.getByLabel('Confirm password', { exact: true }).fill(replacement)
  await a.getByRole('button', { name: 'Replace password and link' }).click()
  await a.getByText('New password and link ready.').waitFor()
  assert(
    link !== (await a.getByLabel('Invite link', { exact: true }).inputValue()),
  )
  await a.getByRole('button', { name: 'Close', exact: true }).click()
  await b.locator('textarea').fill('Still here')
  await b.getByLabel('Send', { exact: true }).click()
  await a.getByText('Still here', { exact: true }).waitFor()
  const alias = await b
    .locator('footer div')
    .evaluate((x) => x.firstChild.textContent)
  await a.getByPlaceholder('Find a pseudonym').fill(alias)
  await a.locator('.people button').filter({ hasText: alias }).first().click()
  await a.getByText(/Text encrypted/).waitFor()
  const send = async (p, t) => {
    await p.locator('textarea').fill(t)
    await p.getByLabel('Send', { exact: true }).click()
  }
  await send(a, 'private test')
  await a.getByText('private test', { exact: true }).waitFor()
  await b.getByLabel('Back to conversations').click()
  await b.locator('nav .avatar').first().click()
  await b.getByText('private test', { exact: true }).waitFor()
  await b.getByLabel('Reply', { exact: true }).first().click()
  const mobileChooser = b.waitForEvent('filechooser')
  await b.getByLabel('Attach files').click()
  await (
    await mobileChooser
  ).setFiles([
    photo,
    {
      name: 'long'.repeat(30) + '.txt',
      mimeType: 'text/plain',
      buffer: Buffer.from('notes'),
    },
  ])
  await send(b, 'reply test')
  await a.getByText('reply test', { exact: true }).waitFor()
  await preview(a)
  await a.locator('blockquote').filter({ hasText: 'private test' }).waitFor()
  await a.getByLabel('Read', { exact: true }).first().waitFor()
  await layout(b, 320, 480, 'private')
  await a.reload()
  await a.locator('nav .avatar').first().click()
  await a.getByText('private test', { exact: true }).waitFor()
  await a.locator('textarea').fill('saved draft')
  await a.getByText('Global lounge').first().click()
  await a.locator('nav .avatar').first().click()
  assert.equal(await a.locator('textarea').inputValue(), 'saved draft')
  await a.getByLabel('Toggle theme').click()
  await layout(a, 1280, 720, 'dark')
  await a.evaluate(() => navigator.serviceWorker.ready.then(() => true))
  await a.context().setOffline(true)
  await a.reload()
  await a.getByText(/Offline or service unavailable/).waitFor()
  assert.deepEqual(errors, [])
  console.log('Browser journeys passed')
} finally {
  await browser.close()
}
