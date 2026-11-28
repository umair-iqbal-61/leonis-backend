import assert from 'node:assert/strict'
import { once } from 'node:events'
import { randomUUID } from 'node:crypto'
import { setTimeout } from 'node:timers/promises'
import { test } from 'node:test'
import express from 'express'

const database = process.env.LEONIS_TEST_DATABASE_URL

test('account recovery and assistant failure handling with simulated providers', { skip: !database }, async t => {
  const db = new URL(database)
  assert.ok(['localhost', '127.0.0.1'].includes(db.hostname) && db.pathname === '/leonis_smoke')
  Object.assign(process.env, {
    DATABASE_URL: database,
    DOTENV_CONFIG_PATH: '/dev/null',
    JWT_SECRET: 'disposable-local-test-secret',
    RESEND_API_KEY: 'test-mail-provider',
    ACCOUNT_EMAIL_FROM: 'accounts@example.test',
    ACCOUNT_EMAIL_ORIGIN: 'http://localhost:5173',
    GROQ_API_KEY: 'test-chat-provider',
  })
  const { default: prisma } = await import('../src/lib/prisma.js')
  const { default: authRoutes } = await import('../src/routes/authRoutes.js')
  const { default: validateToken } = await import('../src/middleware/validateToken.js')
  const { default: verifyPetOwnership } = await import('../src/middleware/verifyPetOwnership.js')
  const { default: petRoutes } = await import('../src/routes/petRoutes.js')
  const { default: visitRoutes } = await import('../src/routes/vetVisitRoutes.js')
  const { default: qualityRoutes } = await import('../src/routes/qualityRoutes.js')
  const { default: chatRoutes } = await import('../src/routes/chatRoutes.js')
  const { default: bcrypt } = await import('bcrypt')

  const request = globalThis.fetch
  const mail = []
  let rejectMail = false
  let sentChat
  t.mock.method(globalThis, 'fetch', async (url, options) => {
    if (url === 'https://api.resend.com/emails') {
      if (rejectMail) return Response.json({ error: 'Simulated mail failure' }, { status: 503 })
      mail.push(JSON.parse(options.body))
      return Response.json({ id: 'simulated-delivery' })
    }
    assert.equal(url, 'https://api.groq.com/openai/v1/chat/completions')
    sentChat = JSON.parse(options.body)
    return Response.json({ error: 'Simulated provider failure' }, { status: 503 })
  })

  const username = 'acceptance-' + randomUUID()
  const assistantUsername = username + '-chat'
  const undeliveredUsername = username + '-mail'
  const limitedUsername = username + '-limit'
  const email = username + '@example.test'
  const password = 'fixture-password'
  const credentials = { username, password }
  const app = express()
  app.set('trust proxy', 'loopback')
  app.use(express.json())
  app.use('/auth', authRoutes)
  app.use(validateToken, petRoutes)
  app.use('/pets/:petId', verifyPetOwnership, visitRoutes, qualityRoutes, chatRoutes)
  const server = app.listen(0, '127.0.0.1')
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    try {
      const owners = await prisma.user.findMany({
        where: { username: { in: [username, assistantUsername, undeliveredUsername, limitedUsername] } },
        select: { id: true },
      })
      const ids = owners.map(owner => owner.id)
      await prisma.pet.deleteMany({ where: { userId: { in: ids } } })
      await prisma.user.deleteMany({ where: { id: { in: ids } } })
    } finally {
      await prisma.$disconnect()
    }
  })
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  async function api(path, { token, body, method = body ? 'POST' : 'GET', status = 200, source } = {}) {
    const response = await request(origin + path, {
      method,
      headers: {
        'Content-Type': 'application/json',
        ...(token && { Authorization: 'Bearer ' + token }),
        ...(source && { 'X-Forwarded-For': source }),
      },
      body: JSON.stringify(body),
    })
    const payload = await response.json()
    assert.equal(response.status, status, path)
    if (status === 429) {
      const wait = Number(response.headers.get('Retry-After'))
      assert.ok(wait > 0 && wait <= 900)
    }
    return payload
  }

  async function emailedToken(path) {
    const deadline = Date.now() + 2000
    while (Date.now() < deadline) {
      const delivery = mail.find(message => message.to.includes(email) && message.text.includes(path))
      if (delivery) {
        const link = new URL(delivery.text.match(/https?:\/\/\S+/)[0])
        assert.equal(link.pathname, path)
        return new URLSearchParams(link.hash.slice(1)).get('token')
      }
      await setTimeout(25)
    }
    assert.fail('Simulated email was not delivered for ' + path)
  }

  await t.test('signup creates no account when verification email is unconfigured', async () => {
    const testKey = process.env.RESEND_API_KEY
    delete process.env.RESEND_API_KEY
    try {
      const unavailable = await api('/auth/register', { body: { ...credentials, email }, status: 503 })
      assert.equal(unavailable.code, 'EMAIL_DISABLED')
      assert.equal(unavailable.token, undefined)
      assert.equal(await prisma.user.findUnique({ where: { username } }), null)
    } finally {
      process.env.RESEND_API_KEY = testKey
    }
  })

  await t.test('a mail delivery failure leaves the account pending verification', async () => {
    rejectMail = true
    try {
      const account = { username: undeliveredUsername, password }
      const signup = await api('/auth/register', { body: { ...account, email: undeliveredUsername + '@example.test' }, status: 202 })
      assert.deepEqual(signup, { verificationRequired: true, sent: false })
      assert.equal((await api('/auth/login', { body: account, status: 403 })).code, 'EMAIL_NOT_VERIFIED')
    } finally {
      rejectMail = false
    }
  })

  await t.test('verification gates sign-in and a single-use reset ends two existing sessions', async () => {
    const missingEmail = await api('/auth/register', { body: credentials, status: 400 })
    assert.equal(missingEmail.code, 'INVALID_EMAIL')
    const signup = await api('/auth/register', { body: { ...credentials, email }, status: 202 })
    assert.equal(signup.verificationRequired, true)
    assert.equal(signup.token, undefined)
    const pending = await api('/auth/login', { body: credentials, status: 403 })
    assert.equal(pending.code, 'EMAIL_NOT_VERIFIED')
    const verification = await emailedToken('/verify-email')
    assert.equal((await api('/auth/verify-email', { body: { token: verification, password } })).verified, true)
    const first = await api('/auth/login', { body: credentials })
    // Session tokens carry second-resolution issue times.
    await setTimeout(1000 - Date.now() % 1000)
    const second = await api('/auth/login', { body: credentials })
    assert.ok(first.token !== second.token)
    for (const { token } of [first, second]) await api('/pets', { token })

    await api('/auth/forgot-password', { body: { email }, status: 202 })
    const reset = await emailedToken('/reset-password')
    const replacement = 'replacement-fixture-password'
    assert.equal((await api('/auth/reset-password', { body: { token: reset, password: replacement } })).reset, true)
    for (const { token } of [first, second]) {
      assert.equal((await api('/pets', { token, status: 401 })).code, 'SESSION_EXPIRED')
    }
    await api('/auth/login', { body: credentials, status: 400 })
    await api('/auth/reset-password', { body: { token: reset, password }, status: 400 })
    const owner = await prisma.user.findUniqueOrThrow({ where: { username } })
    assert.ok(await bcrypt.compare(replacement, owner.password))
    assert.notEqual(owner.password, replacement)
    assert.equal(owner.passwordResetTokenHash, null)
    const signedIn = await api('/auth/login', { body: { username, password: replacement } })
    await api('/pets', { token: signedIn.token })
  })

  await t.test('an unavailable AI provider receives filtered context and leaves the saved visit intact', async () => {
    await prisma.user.create({ data: { username: assistantUsername, password: await bcrypt.hash(password, 10) } })
    const { token } = await api('/auth/login', { body: { username: assistantUsername, password } })
    const { data: pet } = await api('/pets', { token, body: { name: 'Assistant fixture', species: 'rabbit' }, status: 201 })
    const path = '/pets/' + pet.id
    const { data: visit } = await api(path + '/vetvisits', {
      token, status: 201,
      body: { reason: 'Fixture checkup', visitDate: '2025-05-09', nextVisit: '2025-05-08' },
    })
    const before = await api(path + '/quality', { token })
    assert.ok(before.data.findings.some(item => item.ruleId === 'visitOrder' && item.active))
    const failure = await api(path + '/chat', {
      token, status: 502, body: { messages: [{ role: 'user', content: 'Summarize my saved visit.' }] },
    })
    assert.equal(failure.message, 'The chat provider is unavailable.')
    const context = JSON.parse(sentChat.messages[0].content.split('Saved records: ').at(-1))
    const [visible] = context.vetVisits
    assert.equal(visible.reason, visit.reason)
    assert.equal(Object.hasOwn(visible, 'visitDate'), false)
    assert.equal(Object.hasOwn(visible, 'nextVisit'), false)
    assert.deepEqual((await api(path + '/vetvisits/' + visit.id, { token })).data, visit)
    assert.deepEqual(await api(path + '/quality', { token }), before)
  })

  await t.test('failed sign-ins are limited by source and username while successful sign-ins preserve both budgets', async () => {
    await prisma.user.create({ data: { username: limitedUsername, password: await bcrypt.hash(password, 4) } })
    const valid = { username: limitedUsername, password }
    const sharedSource = '192.0.2.20'
    for (let index = 0; index < 12; index++) await api('/auth/login', { body: valid, source: sharedSource })
    const singleName = { username: 'unknown-single-name', password }
    for (let index = 0; index < 10; index++) {
      await api('/auth/login', { body: singleName, source: sharedSource, status: 400 })
    }
    assert.equal((await api('/auth/login', { body: singleName, source: sharedSource, status: 429 })).code, 'AUTH_RATE_LIMIT')
    for (let index = 0; index < 20; index++) {
      await api('/auth/login', { body: { username: 'unknown-' + index, password }, source: sharedSource, status: 400 })
    }
    assert.equal((await api('/auth/login', { body: valid, source: sharedSource, status: 429 })).code, 'AUTH_RATE_LIMIT')
    assert.ok((await api('/auth/login', { body: valid, source: '192.0.2.21' })).token)
  })
})
