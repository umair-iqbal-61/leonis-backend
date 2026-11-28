import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assess } from '../src/quality/rules.js'
import { cases } from '../benchmark/fixtures.js'
import { asOf, evaluate, findingKey } from '../benchmark/evaluate.js'

for (const [label, animal, expected] of cases) {
  test(label, () => {
    const findings = assess(animal, { asOf })
    assert.deepEqual(findings.map(findingKey).sort(), [...expected].sort())
    assert.deepEqual(assess(structuredClone(animal), { asOf }), findings)
  })
}

test('cross-record checks detect findings beyond the validation baseline', () => {
  assert.ok(evaluate(false).overall.recall > evaluate(true).overall.recall)
})

const [, cleanProfile] = cases.find(([label]) => label === 'clean cat')
const rulePresent = (ruleId, changes) => assess({ ...cleanProfile, ...changes }, { asOf })
  .some(finding => finding.ruleId === ruleId)

test('required profile fields, age and weight distinguish valid boundary values from invalid ones', () => {
  assert.ok(rulePresent('profileRequired', { species: '' }))
  assert.equal(rulePresent('profileRequired', { species: 'other' }), false)
  for (const age of [-1, 0.5]) assert.ok(rulePresent('ageNonnegative', { age }))
  for (const age of [null, 0]) assert.equal(rulePresent('ageNonnegative', { age }), false)
  for (const weight of [0, -0.01, 'invalid']) assert.ok(rulePresent('weightPositive', { weight }))
  for (const weight of [null, 0.01]) assert.equal(rulePresent('weightPositive', { weight }), false)
})

test('milk checks distinguish missing, invalid and zero volume', () => {
  const outcome = (ruleId, fields) => rulePresent(ruleId, {
    species: 'dairy-cattle',
    dairyRecords: [{ id: 1, kind: 'MILK_YIELD', recordedOn: asOf, ...fields }],
  })
  assert.ok(outcome('milkRequired', { liters: '' }))
  assert.equal(outcome('milkRequired', { liters: 0 }), false)
  assert.equal(outcome('milkRequired', { kind: 'BREEDING' }), false)
  assert.ok(outcome('milkValid', { liters: 'invalid' }))
  assert.equal(outcome('milkValid', { liters: 0, unit: 'L' }), false)
})

test('visit dates accept the assessment day and a same-day or unspecified follow-up', () => {
  const visit = { id: 1, reason: 'Checkup', visitDate: asOf }
  assert.equal(rulePresent('dateValid', { vetVisits: [visit] }), false)
  assert.ok(rulePresent('dateValid', { vetVisits: [{ ...visit, visitDate: null }] }))
  assert.ok(rulePresent('dateValid', { vetVisits: [{ ...visit, visitDate: '2026-06-15' }] }))
  for (const nextVisit of [undefined, asOf, '2026-06-15']) {
    assert.equal(rulePresent('visitOrder', { vetVisits: [{ ...visit, nextVisit }] }), false)
  }
  assert.ok(rulePresent('visitOrder', { vetVisits: [{ ...visit, nextVisit: '2026-06-13' }] }))
})

test('calving order requires a strictly later breeding and no earlier one', () => {
  const calving = { id: 1, kind: 'CALVING', recordedOn: '2026-06-02' }
  const check = (...dates) => rulePresent('calvingOrder', {
    species: 'dairy-cattle',
    dairyRecords: [calving, ...dates.map((recordedOn, index) => ({ id: index + 2, kind: 'BREEDING', recordedOn }))],
  })
  assert.equal(check(), false)
  assert.equal(check('2026-06-02'), false)
  assert.ok(check('2026-06-03'))
  assert.equal(check('2026-06-01', '2026-06-03'), false)
})

test('weight jumps respect the threshold, prior-reading count and seven-day interval', () => {
  const history = [1, 2, 3].map(id => ({ id, weight: 100, createdAt: `2026-06-0${id}` }))
  const check = (weight, createdAt, preceding = history) => rulePresent('weightChange', {
    weights: [...preceding, { id: 4, weight, createdAt }],
  })
  assert.equal(check(135, '2026-06-10'), false)
  assert.ok(check(135.01, '2026-06-10'))
  assert.equal(check(135.01, '2026-06-11'), false)
  assert.equal(check(135.01, '2026-06-10', history.slice(1)), false)
  const varied = history.map((item, index) => ({ ...item, weight: [80, 100, 120][index] }))
  assert.equal(check(220, '2026-06-10', varied), false)
  assert.ok(check(221, '2026-06-10', varied))
})

test('chat excludes flagged values while keeping unrelated fields and owner dismissals', async () => {
  const { chatContext } = await import('../src/quality/chatContext.js')
  const [, animal] = cases.find(([name]) => name === 'suspect abrupt weight change')
  const [finding] = assess(animal, { asOf })
  const reviewed = chatContext(animal, [{ ...finding, status: 'REVIEWED', active: true }])
  assert.equal(reviewed.weights[0].weight, undefined)
  assert.equal(reviewed.weights[0].createdAt, '2026-06-04')
  assert.equal(reviewed.weights[1].weight, 4.2)
  assert.deepEqual(reviewed.uncertainFields, { 'weight:4': ['weight'] })
  assert.equal(chatContext(animal, [{ ...finding, status: 'DISMISSED', active: true }]).weights[0].weight, 42)
})

test('chat omits dairy categories for pets and retains cattle records with review filtering', async () => {
  const { chatContext } = await import('../src/quality/chatContext.js')
  const [, cleanAnimal] = cases.find(([name]) => name === 'clean cat')
  const animal = {
    ...cleanAnimal,
    dairyRecords: [{ id: 91, kind: 'MILK_YIELD', recordedOn: '2026-06-01', liters: 12 }],
  }
  const findings = [{
    active: true, status: 'OPEN',
    records: [{ type: 'dairy', id: 91, fields: ['liters'] }],
  }]
  for (const species of ['cat', 'dog']) {
    const context = chatContext({ ...animal, species }, findings)
    assert.equal(Object.hasOwn(context, 'dairyRecords'), false)
    assert.deepEqual(context.uncertainFields, {})
    assert.equal(context.profile.species, species)
  }
  const cattle = chatContext({ ...animal, species: 'dairy-cattle' }, findings)
  assert.equal(cattle.dairyRecords[0].id, 91)
  assert.equal(cattle.dairyRecords[0].liters, undefined)
  assert.deepEqual(cattle.uncertainFields, { 'dairy:91': ['liters'] })
  assert.deepEqual(chatContext({ ...animal, species: 'dairy-cattle', dairyRecords: [] }, []).dairyRecords, [])
})
