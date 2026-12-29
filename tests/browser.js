import { chromium } from 'playwright'
import assert from 'node:assert/strict'
import { origin } from './client.js'
const browser = await chromium.launch({ channel: 'chrome' })
const errors = []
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
  assert.equal(await p.locator('select').count(), 0)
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
  await a.locator('textarea').fill('Hello room')
  await a.getByLabel('Send', { exact: true }).click()
  await b.getByText('Hello room', { exact: true }).waitFor()
  await b.reload()
  await b.getByLabel('Back to conversations').click()
  await b.locator('nav').getByText(title).click()
  await b.getByText('Hello room', { exact: true }).waitFor()
  const secretRoom = 'Quiet room ' + Date.now()
  await a.getByRole('button', { name: 'Create room' }).click()
  await a.getByLabel('Room name').fill(secretRoom)
  await a.getByRole('radio', { name: 'Private' }).check()
  await a
    .getByRole('dialog')
    .getByRole('button', { name: 'Create room' })
    .click()
  const code = await a.getByLabel('Room code', { exact: true }).inputValue()
  const link = await a.getByLabel('Invite link', { exact: true }).inputValue()
  assert(link.startsWith(origin + '/#invite='))
  await a.getByRole('button', { name: 'Close', exact: true }).click()
  await a.locator('textarea').fill('Invite test')
  await a.getByLabel('Send', { exact: true }).click()
  await a.getByText('Invite test', { exact: true }).waitFor()
  await b.getByLabel('Back to conversations').click()
  assert.equal(await b.locator('nav').getByText(secretRoom).count(), 0)
  await b.getByRole('button', { name: 'Join room' }).click()
  await b.getByLabel('Room code or invite link').fill(code)
  await b.getByRole('dialog').getByRole('button', { name: 'Join room' }).click()
  await b.getByText('Invite test', { exact: true }).waitFor()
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
  await c.close()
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
  await b.locator('input[type=file]').setInputFiles({
    name: 'long'.repeat(30) + '.txt',
    mimeType: 'text/plain',
    buffer: Buffer.from('notes'),
  })
  await send(b, 'reply test')
  await a.getByText('reply test', { exact: true }).waitFor()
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
