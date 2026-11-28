import assert from 'node:assert/strict'
import { test } from 'node:test'
import { assess } from '../src/quality/rules.js'
import { assessRecordQuality } from '../src/quality/speciesGuide.js'
import { chatContext } from '../src/quality/chatContext.js'
import { missingVaccinations, vaccinationName } from '../src/quality/vaccinationCatalog.js'

const asOf = '2026-10-20'
const dog = { id: 1, name: 'Leo', species: 'dog', weights: [], vetVisits: [], meals: [], dairyRecords: [] }
const dose = (id, vaccineKey, dateGiven, extra = {}) => ({
  id, vaccineKey, vaccineName: vaccinationName(vaccineKey), dateGiven, ...extra,
})
const combination = dose(2, 'canineCombination', asOf)
const outcomes = records => assess({ ...dog, vaccinations: records }, { asOf })

test('missing vaccination findings use the selected species and count combination records', () => {
  const [missing] = assessRecordQuality(dog, { asOf })
  assert.equal(missing.ruleId, 'vaccinationHistoryMissing')
  assert.deepEqual(missing.parameters.missing, ['canineDistemper', 'canineAdenovirus', 'canineParvovirus'])
  assert.deepEqual(missingVaccinations('dog', [combination]), [])
  assert.deepEqual(missingVaccinations('cat', [dose(3, 'felineCombination', asOf)]), [])
  assert.deepEqual(missingVaccinations('dairy-cattle', [dose(4, 'cattleFmd', asOf)]), ['cattleHs'])
  assert.deepEqual(missingVaccinations('bird', []), [])
  const custom = { vaccineName: '  CANINE DISTEMPER  ' }
  assert.deepEqual(missingVaccinations('dog', [custom]), ['canineAdenovirus', 'canineParvovirus'])
  assert.deepEqual(missingVaccinations('dog', [dose(3, 'felineCombination', asOf)]), missing.parameters.missing)
  assert.deepEqual(assessRecordQuality({ ...dog, vaccinations: [combination] }, { asOf }), [])
})

test('vaccination date validity and due date ordering have separate boundaries', () => {
  assert.deepEqual(outcomes([combination]), [])
  assert.deepEqual(outcomes([{ ...combination, nextDue: asOf }]), [])
  assert.deepEqual(outcomes([{ ...combination, nextDue: '2026-10-21' }]), [])
  assert.equal(outcomes([{ ...combination, nextDue: '2026-10-19' }])[0].ruleId, 'vaccinationOrder')
  for (const dateGiven of ['2026-10-21', '2026-02-30', null]) {
    assert.equal(outcomes([{ ...combination, dateGiven }])[0].ruleId, 'dateValid')
  }
})

test('vaccination duplicates use names and dates, and active findings filter the latest five records sent to chat', () => {
  const first = dose(2, 'canineDistemper', asOf, { notes: 'Private note' })
  const second = { ...first, id: 3, vaccineKey: null, vaccineName: 'Canine distemepr' }
  const findings = outcomes([first, second])
  assert.equal(findings[0].ruleId, 'duplicate')
  assert.deepEqual(outcomes([first, { ...second, dateGiven: '2026-10-19' }]), [])
  assert.deepEqual(outcomes([first, dose(4, 'canineParvovirus', asOf)]), [])
  const earlier = Array.from({ length: 5 }, (_, i) => ({ ...first, id: 10 + i, dateGiven: '2026-10-0' + (i + 1) }))
  const animal = { ...dog, vaccinations: [...earlier, first, second] }
  const active = { ...findings[0], active: true, status: 'REVIEWED' }
  const context = chatContext(animal, [active])
  assert.equal(context.vaccinations.length, 5)
  assert.deepEqual(context.vaccinations.slice(0, 2), [{ id: 3 }, { id: 2 }])
  const { vaccinations } = chatContext(animal, [{ ...active, status: 'DISMISSED' }])
  assert.equal(vaccinations[0].vaccineName, second.vaccineName)
  assert.equal(vaccinations[0].notes, undefined)
})
