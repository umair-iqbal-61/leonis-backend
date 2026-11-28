import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { isAbsolute, join } from 'node:path'

function capturedVerification(email) {
  const folder = process.env.LEONIS_TEST_MAILBOX
  assert.ok(folder && isAbsolute(folder), 'Set LEONIS_TEST_MAILBOX to a disposable directory.')
  return join(folder, createHash('sha256').update(email).digest('hex'))
}

if (process.env.LEONIS_TEST_MOCK_RESEND === '1') {
  const db = new URL(process.env.DATABASE_URL)
  assert.ok(['localhost', '127.0.0.1'].includes(db.hostname) && db.pathname === '/leonis_smoke')
  Object.assign(process.env, {
    RESEND_API_KEY: 'disposable-mock',
    ACCOUNT_EMAIL_FROM: 'accounts@example.test',
    ACCOUNT_EMAIL_ORIGIN: 'http://localhost:5173',
  })
  const fetchOriginal = globalThis.fetch
  globalThis.fetch = async (url, options) => {
    if (url !== 'https://api.resend.com/emails') return fetchOriginal(url, options)
    const { to: [email], text } = JSON.parse(options.body)
    assert.ok(email.endsWith('@example.test'))
    const link = new URL(text.match(/https?:\/\/\S+/)[0])
    const token = new URLSearchParams(link.hash.slice(1)).get('token')
    await writeFile(capturedVerification(email), token, { mode: 0o600 })
    return Response.json({ id: 'simulated-mail' })
  }
}

export async function signupTestAccount(api, credentials) {
  assert.equal(api, 'http://localhost:7462/api')
  const { username, password } = credentials
  const email = username + '@example.test'
  async function post(path, body, status) {
    const res = await fetch(api + '/auth/' + path, {
      method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body),
    })
    assert.equal(res.status, status, path)
    return res.json()
  }
  const signup = await post('register', { ...credentials, email }, 202)
  assert.equal(signup.verificationRequired, true)
  assert.equal(signup.sent, true)
  const token = await readFile(capturedVerification(email), 'utf8')
  await post('verify-email', { token, password }, 200)
  return post('login', { username, password }, 200)
}
