import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { once } from 'node:events'
import { test } from 'node:test'
import express from 'express'

const database = process.env.LEONIS_TEST_DATABASE_URL

test('gallery photo deletion keeps the record on storage failure and can be retried', { skip: !database }, async t => {
  const db = new URL(database)
  assert.ok(['localhost', '127.0.0.1'].includes(db.hostname) && db.pathname === '/leonis_smoke')
  Object.assign(process.env, { DATABASE_URL: database, DOTENV_CONFIG_PATH: '/dev/null', JWT_SECRET: 'disposable-photo-test-secret' })
  const { default: prisma } = await import('../src/lib/prisma.js')
  const { default: cloudinary } = await import('../src/lib/cloudinary.js')
  const { default: validateToken } = await import('../src/middleware/validateToken.js')
  const { default: verifyPetOwnership } = await import('../src/middleware/verifyPetOwnership.js')
  const { default: photoRoutes } = await import('../src/routes/photoRoutes.js')
  const { issueSession } = await import('../src/account/accountCredentials.js')
  const { default: bcrypt } = await import('bcrypt')

  const app = express()
  app.use(express.json())
  app.use('/pets/:petId', validateToken, verifyPetOwnership, photoRoutes)
  const server = app.listen(0, '127.0.0.1')
  const ownerIds = []
  t.after(async () => {
    if (server.listening) await new Promise(resolve => server.close(resolve))
    try {
      await prisma.pet.deleteMany({ where: { userId: { in: ownerIds } } })
      await prisma.user.deleteMany({ where: { id: { in: ownerIds } } })
    } finally {
      await prisma.$disconnect()
    }
  })
  await once(server, 'listening')
  const origin = `http://127.0.0.1:${server.address().port}`
  async function request(path, user, method, status, body) {
    const response = await fetch(origin + path, {
      method,
      body: JSON.stringify(body),
      headers: { Authorization: 'Bearer ' + issueSession(user), 'Content-Type': 'application/json' },
    })
    assert.equal(response.status, status)
    return response.json()
  }

  async function makeUser() {
    const user = await prisma.user.create({ data: { username: 'photos-' + randomUUID(), password: await bcrypt.hash(randomUUID(), 4) } })
    ownerIds.push(user.id)
    return user
  }
  const owner = await makeUser()
  const other = await makeUser()
  const pet = await prisma.pet.create({ data: { userId: owner.id, name: 'Photo fixture', species: 'cat' } })
  const added = await prisma.photo.create({ data: { petId: pet.id, url: 'https://cdn.example.test/photo.jpg', storageKey: 'photo-fixture', title: 'Saved document' } })
  const path = `/pets/${pet.id}/photos`
  const photoPath = `${path}/${added.id}`
  let calls = 0
  const remove = t.mock.method(cloudinary.uploader, 'destroy', async (key, options) => {
    assert.equal(key, added.storageKey)
    assert.deepEqual(options, { invalidate: true, timeout: 15_000 })
    if (++calls === 1) throw new Error('Simulated outage')
    if (calls === 2) return { result: 'unconfirmed' }
    return { result: 'not found' }
  })

  await request(photoPath, other, 'DELETE', 404)
  await request(photoPath, other, 'PATCH', 404, { title: 'Foreign edit' })
  for (const invalid of [{}, { title: ['Invalid'] }, { title: 'x'.repeat(121) }, { title: 'Invalid\0text' }]) {
    assert.equal((await request(photoPath, owner, 'PATCH', 400, invalid)).code, 'INVALID_PHOTO_TITLE')
  }
  const renamed = await request(photoPath, owner, 'PATCH', 200, { title: '  Updated document  ' })
  assert.equal(renamed.data.title, 'Updated document')
  assert.equal(renamed.data.url, added.url)
  assert.equal(renamed.data.storageKey, added.storageKey)
  assert.equal((await request(path, owner, 'GET', 200)).data[0].title, 'Updated document')
  assert.equal((await request(photoPath, owner, 'PATCH', 200, { title: ' ' })).data.title, null)
  assert.equal((await request(path, owner, 'GET', 200)).data[0].title, null)
  await request(photoPath, owner, 'PATCH', 200, { title: added.title })
  assert.equal(remove.mock.callCount(), 0)
  for (let attempt = 0; attempt < 2; attempt++) {
    const error = await request(photoPath, owner, 'DELETE', 502)
    assert.equal(error.code, 'PHOTO_DELETE_UNAVAILABLE')
    const gallery = await request(path, owner, 'GET', 200)
    assert.equal(gallery.data[0].title, 'Saved document')
  }
  await request(photoPath, owner, 'DELETE', 200)
  assert.deepEqual((await request(path, owner, 'GET', 200)).data, [])
  await request(photoPath, owner, 'DELETE', 404)
  assert.equal(remove.mock.callCount(), 3)
})
