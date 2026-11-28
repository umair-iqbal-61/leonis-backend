import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { test } from 'node:test'
import { signupTestAccount } from './support/verifiedSignup.js'

const api = process.env.LEONIS_TEST_API_URL

test('the reminders overview spans owned animals while notifications remain active-only', { skip: !api }, async () => {
  assert.equal(api, 'http://localhost:7462/api')
  async function request(path, token, method = 'GET', body, status = 200) {
    const response = await fetch(api + path, {
      method,
      headers: { 'Content-Type': 'application/json', ...(token && { Authorization: 'Bearer ' + token }) },
      body: JSON.stringify(body),
    })
    const payload = await response.json()
    assert.equal(response.status, status, JSON.stringify(payload))
    return payload.data ?? payload
  }
  const register = async () => (await signupTestAccount(api, {
    username: 'reminders-' + randomUUID(), password: 'disposable-password',
  })).token
  const owner = await register()
  const other = await register()
  const animals = []
  async function addAnimal(token, name, species) {
    const animal = await request('/pets', token, 'POST', { name, species }, 201)
    animals.push({ token, path: `/pets/${animal.id}` })
    return animals.at(-1).path + '/reminders'
  }
  const fields = { title: 'Daily feed', type: 'feeding', remindAt: '08:30', days: ['daily'] }

  try {
    const petPath = await addAnimal(owner, 'Reminder cat', 'cat')
    const cattlePath = await addAnimal(owner, 'Reminder cow', 'dairy-cattle')
    const otherPath = await addAnimal(other, 'Other cat', 'cat')
    const pet = await request(petPath, owner, 'POST', fields, 201)
    const cattle = await request(cattlePath, owner, 'POST', { ...fields, title: 'Evening feed', isActive: false }, 201)
    await request(otherPath, other, 'POST', fields, 201)
    const overview = '/reminders?includeInactive=true'

    assert.deepEqual((await request(overview, owner)).map(row => [row.id, row.pet.name, row.isActive]),
      [[cattle.id, 'Reminder cow', false], [pet.id, 'Reminder cat', true]])
    assert.deepEqual((await request('/reminders', owner)).map(row => row.id), [pet.id])
    await request(`${cattlePath}/${cattle.id}`, other, 'PATCH', { isActive: true }, 404)
    await request(`${cattlePath}/${cattle.id}`, owner, 'PATCH', { isActive: true })
    assert.deepEqual((await request('/reminders', owner)).map(row => row.id), [cattle.id, pet.id])
    await request(`${cattlePath}/${cattle.id}`, owner, 'DELETE')
    assert.deepEqual((await request(overview, owner)).map(row => row.id), [pet.id])

    for (const days of [undefined, [], 'daily', ['someday']]) {
      const invalidDays = await request(petPath, owner, 'POST', { ...fields, days }, 400)
      assert.equal(invalidDays.code, 'INVALID_REMINDER_DAYS')
    }
    for (const [patch, code] of [
      [{ title: '  ' }, 'INVALID_REMINDER_TITLE'],
      [{ title: 'x'.repeat(101) }, 'INVALID_REMINDER_TITLE'],
      [{ title: 'Null\0character' }, 'INVALID_REMINDER_TITLE'],
      [{ title: 1 }, 'INVALID_REMINDER_TITLE'],
      [{ type: 'unsupported' }, 'INVALID_REMINDER_TYPE'],
      [{ isActive: 'false' }, 'INVALID_REMINDER_ACTIVE'],
      [{ isActive: null }, 'INVALID_REMINDER_ACTIVE'],
    ]) {
      const rejected = await request(petPath, owner, 'POST', { ...fields, ...patch }, 400)
      const rejectedPatch = await request(`${petPath}/${pet.id}`, owner, 'PATCH', patch, 400)
      assert.equal(rejected.code, code)
      assert.equal(rejectedPatch.code, code)
    }
    assert.equal((await request(`${petPath}/${pet.id}`, owner)).title, pet.title)
    for (const patch of [{ days: [] }, { days: null }, { remindAt: '24:00' }, { remindAt: '08:60' }, { remindAt: null }]) {
      await request(`${petPath}/${pet.id}`, owner, 'PATCH', patch, 400)
    }
    const edited = await request(`${petPath}/${pet.id}`, owner, 'PATCH', { title: 'Edited feed' })
    assert.equal(edited.remindAt, pet.remindAt)
    assert.deepEqual(edited.days, pet.days)
  } finally {
    for (const { token, path } of animals) await request(path, token, 'DELETE')
  }
})
