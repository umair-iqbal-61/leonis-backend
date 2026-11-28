import assert from 'node:assert/strict'
import { test } from 'node:test'
import { signupTestAccount } from './support/verifiedSignup.js'

const api = process.env.LEONIS_TEST_API

const otherFindings = report => report.findings.filter(item => item.ruleId !== 'vaccinationHistoryMissing')

test('owner can review and resolve automatically refreshed findings', { skip: !api }, async () => {
  async function request(path, { token, method = 'GET', body, expected = 200 } = {}) {
    const result = await fetch(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: `Bearer ${token}` }) },
      body: JSON.stringify(body),
    })
    const payload = await result.json()
    assert.equal(result.status, expected, JSON.stringify(payload))
    return payload.data ?? payload
  }

  const register = username => signupTestAccount(api, {
    username: `quality-${username}-${crypto.randomUUID()}`, password: crypto.randomUUID(),
  })
  const { token } = await register('owner')
  const other = (await register('other')).token
  const animal = await request('/pets', {
    token, method: 'POST', expected: 201, body: { name: 'Integration cow', species: 'dairy-cattle' },
  })
  const base = `/pets/${animal.id}`
  const record = { kind: 'MILK_YIELD', recordedOn: '2025-06-01', liters: null }

  try {
    const stored = await request(base + '/dairy', { token, method: 'POST', expected: 201, body: record })
    let report = await request(base + '/quality', { token })
    assert.equal(otherFindings(report).filter(item => item.active).length, 1)
    const [finding] = otherFindings(report)
    assert.equal(finding.ruleId, 'milkRequired')

    await request(base + '/quality', { token: other, expected: 404 })
    await request(base + '/quality/check', { token: other, method: 'POST', expected: 404 })
    await request(base + '/dairy', { token: other, expected: 404 })
    const reviewPath = base + '/quality/findings/' + finding.id
    const ownOtherAnimal = await request('/pets', {
      token: other, method: 'POST', expected: 201, body: { name: 'Other animal', species: 'cat' },
    })
    try {
      await request('/pets/' + ownOtherAnimal.id + '/quality/findings/' + finding.id, {
        token: other, method: 'PATCH', expected: 404, body: { status: 'DISMISSED' },
      })
    } finally {
      await request('/pets/' + ownOtherAnimal.id, { token: other, method: 'DELETE' })
    }
    await request(reviewPath, { token, method: 'PATCH', expected: 409, body: { status: 'RESOLVED' } })
    await request(reviewPath, { token, method: 'PATCH', body: { status: 'REVIEWED' } })
    const [recheck, repeated] = await Promise.all([
      request(base + '/quality/check', { token, method: 'POST' }),
      request(base + '/quality/check', { token, method: 'POST' }),
    ])
    for (const result of [recheck, repeated]) {
      const findings = otherFindings(result)
      assert.equal(findings.length, 1)
      assert.equal(findings[0].id, finding.id)
      assert.equal(findings[0].status, 'REVIEWED')
    }
    await request(base + '/dairy/' + stored.id, { token, method: 'PUT', body: { ...record, liters: 12 } })
    await request(reviewPath, { token, method: 'PATCH', body: { status: 'RESOLVED' } })
    report = await request(base + '/quality', { token })
    assert.equal(otherFindings(report).filter(item => item.active).length, 0)
    assert.equal(report.counts.resolved, 1)
    assert.equal(otherFindings(report)[0].id, finding.id)
    await request(base + '/dairy/' + stored.id, {
      token, method: 'PUT', body: { ...record, liters: 12, session: 'MORNING' },
    })
    const evening = await request(base + '/dairy', {
      token, method: 'POST', expected: 201, body: { ...record, liters: 12, session: 'EVENING' },
    })
    assert.equal(otherFindings(await request(base + '/quality', { token })).filter(item => item.active).length, 0)
    const preserved = await request(base + '/dairy/' + stored.id, {
      token, method: 'PUT', body: { ...record, liters: 12 },
    })
    assert.equal(preserved.session, 'MORNING')
    await request(base + '/dairy/' + evening.id, {
      token, method: 'PUT', expected: 400, body: { ...record, liters: 12, session: 'INVALID' },
    })
    await request(base + '/dairy/' + evening.id, {
      token, method: 'PUT', body: { ...record, liters: 12, session: 'MORNING' },
    })
    const duplicateReport = await request(base + '/quality', { token })
    assert.equal(duplicateReport.findings.filter(item => item.active && item.ruleId === 'duplicate').length, 1)
    const cleared = await request(base + '/dairy/' + evening.id, {
      token, method: 'PUT', body: { ...record, liters: 12, session: null },
    })
    assert.equal(cleared.session, null)

    const vetPath = base + '/vetvisits'
    const visit = await request(vetPath, {
      token, method: 'POST', expected: 201,
      body: { reason: 'Checkup', visitDate: '2025-06-15', nextVisit: '2025-06-12' },
    })
    const beforeEdit = await request(base + '/quality', { token })
    const orderFinding = beforeEdit.findings.find(item => item.ruleId === 'visitOrder')
    assert.equal(orderFinding?.status, 'OPEN')
    const orderReviewPath = base + '/quality/findings/' + orderFinding.id
    await request(orderReviewPath, { token, method: 'PATCH', body: { status: 'REVIEWED' } })
    await request(vetPath + '/' + visit.id, { token, method: 'PATCH', body: { nextVisit: '2025-06-11' } })
    const afterEdit = await request(base + '/quality', { token })
    const reopened = afterEdit.findings.find(item => item.id === orderFinding.id)
    assert.equal(reopened.active, true)
    assert.equal(reopened.status, 'OPEN')
    assert.equal(reopened.reviewedAt, null)
  } finally {
    await request(base, { token, method: 'DELETE' })
  }
})

test('species findings clear after record entry and remain owner-scoped', { skip: !api }, async () => {
  async function request(path, token, method = 'GET', body, status = 200) {
    const response = await fetch(api + path, {
      method, headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    })
    const payload = await response.json()
    assert.equal(response.status, status, JSON.stringify(payload))
    return payload.data ?? payload
  }
  const { token } = await signupTestAccount(api, {
    username: 'species-' + crypto.randomUUID(), password: crypto.randomUUID(),
  })
  const other = await signupTestAccount(api, {
    username: 'species-other-' + crypto.randomUUID(), password: crypto.randomUUID(),
  })
  const pet = await request('/pets', token, 'POST', { name: 'Species test', species: 'cat' }, 201)
  const base = '/pets/' + pet.id
  try {
    const guide = await request(base + '/guide', token)
    assert.equal(guide[0].id, 'companion-records')
    assert.ok(guide[0].text.ur)
    await request(base + '/guide', other.token, 'GET', undefined, 404)
    await request(base + '/vetvisits', token, 'POST', { reason: 'Check', visitDate: '2026-10-01' }, 201)
    const report = await request(base + '/quality', token)
    const finding = report.findings.find(item => item.ruleId === 'weightHistoryMissing')
    assert.ok(finding.active)
    assert.ok(finding.source.url.startsWith('https://www.aaha.org/'))
    await request(base + '/quality/findings/' + finding.id, token, 'PATCH', { status: 'DISMISSED' })
    const repeated = await request(base + '/quality/check', token, 'POST')
    assert.equal(repeated.findings.find(item => item.id === finding.id).status, 'DISMISSED')
    await request(base + '/weights', token, 'POST', { weight: 4 }, 201)
    const corrected = await request(base + '/quality', token)
    assert.equal(corrected.findings.find(item => item.id === finding.id).active, false)
  } finally {
    await request(base, token, 'DELETE')
  }
})
