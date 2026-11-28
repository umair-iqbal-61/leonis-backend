import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { signupTestAccount } from './support/verifiedSignup.js'

const api = process.env.LEONIS_TEST_API_URL

test('care record input errors leave stored data unchanged and reviewable findings still run', { skip: !api }, async () => {
  assert.equal(api, 'http://localhost:7462/api')
  let token
  async function request(path, method = 'GET', body, expected = 200) {
    const res = await fetch(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    })
    const payload = await res.json()
    assert.equal(res.status, expected, JSON.stringify(payload))
    return payload
  }

  const account = await signupTestAccount(api, { username: 'care-' + randomUUID(), password: 'disposable-password' })
  token = account.token
  for (const fields of [{ species: 'unsupported' }, { name: '  ' }, { age: 1.5 }, { gender: true }, { weight: 0 }]) {
    await request('/pets', 'POST', { name: 'Care cat', species: 'cat', ...fields }, 400)
  }
  const invalidAge = await request('/pets', 'POST', { name: 'Care cat', species: 'cat', age: -1 }, 400)
  assert.equal(invalidAge.code, 'INVALID_ANIMAL_AGE')
  assert.deepEqual((await request('/pets')).data, [])
  const { data: pet } = await request('/pets', 'POST', { name: 'Care cat', species: 'cat', age: 0, gender: 'unknown' }, 201)
  const path = '/pets/' + pet.id
  try {
    await request(path, 'PATCH', { species: null }, 400)
    assert.equal((await request(path)).data.species, 'cat')
    for (const body of [{ name: 5 }, { name: 'Dinner', amount: {} }, { name: ' ' }]) await request(path + '/meals', 'POST', body, 400)
    const { data: meal } = await request(path + '/meals', 'POST', { name: 'Dinner', amount: '1 scoop' }, 201)
    const invalidMeal = await request(path + '/meals/' + meal.id, 'PATCH', { name: null }, 400)
    assert.equal(invalidMeal.code, 'MEAL_NAME_REQUIRED')
    assert.equal((await request(path + '/meals/' + meal.id)).data.name, 'Dinner')
    for (const weight of [false, '0x10', '1e35', '1e-40']) await request(path + '/weights', 'POST', { weight }, 400)
    const invalidNotes = await request(path + '/weights', 'POST', { weight: '4.2', notes: 5 }, 400)
    assert.equal(invalidNotes.code, 'INVALID_WEIGHT_NOTES')
    assert.equal((await request(path + '/weights', 'POST', { weight: '4.2' }, 201)).data.weight, '4.2')
    await request(path + '/meals', 'POST', { name: 'Dinner', notes: 'Invalid\0note' }, 400)
    const precision = '5.123456789123456789'
    await request(path, 'PATCH', { weight: precision })
    assert.equal((await request(path)).data.weight, precision)

    for (const visitDate of [1, '  ', '2025-02-29', '2024-02-30T12:00:00Z']) {
      await request(path + '/vetvisits', 'POST', { reason: 'Checkup', visitDate }, 400)
    }
    const { data: visit } = await request(path + '/vetvisits', 'POST', {
      reason: 'Checkup', visitDate: '2024-02-29', nextVisit: '2024-02-28',
    }, 201)
    assert.equal(visit.visitDate, '2024-02-29T00:00:00.000Z')
    const visitPath = path + '/vetvisits/' + visit.id
    await request(visitPath, 'PATCH', { visitDate: null }, 400)
    const invalidFollowUp = await request(visitPath, 'PATCH', { nextVisit: false }, 400)
    assert.equal(invalidFollowUp.code, 'INVALID_VET_FOLLOW_UP_DATE')
    assert.equal((await request(visitPath)).data.nextVisit, visit.nextVisit)
    assert.ok((await request(path + '/quality')).data.findings.some(item => item.ruleId === 'visitOrder' && item.active))
    await request(visitPath, 'PATCH', { nextVisit: null })
    assert.equal((await request(visitPath)).data.nextVisit, null)
    assert.ok(!(await request(path + '/quality')).data.findings.some(item => item.ruleId === 'visitOrder' && item.active))
  } finally {
    await request(path, 'DELETE')
  }
})
