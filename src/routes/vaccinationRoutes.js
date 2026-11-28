import { Router } from 'express'
import prisma from '../lib/prisma.js'
import { changeAnimal } from '../quality/service.js'
import { vaccinationGuide, vaccinationName } from '../quality/vaccinationCatalog.js'

const router = Router()
const notFound = res => res.status(404).json({ message: 'Vaccination record not found.' })

function calendarDate(value) {
  if (typeof value !== 'string' || !/^[1-9]\d{3}-\d{2}-\d{2}$/.test(value)) return null
  const date = new Date(value)
  return Number.isFinite(date.getTime()) && date.toISOString().slice(0, 10) === value ? date : null
}

function vaccinationData(input) {
  const { vaccineKey, vaccineName: customName, dateGiven, nextDue, vetName, notes } = input ?? {}
  if (vaccineKey != null && typeof vaccineKey !== 'string') return null
  if (vetName != null && (typeof vetName !== 'string' || vetName.length > 100)) return null
  if (notes != null && (typeof notes !== 'string' || notes.length > 2000)) return null
  const key = vaccineKey || null
  const name = key ? vaccinationName(key) : typeof customName === 'string' && customName.trim()
  const given = calendarDate(dateGiven)
  const due = nextDue === '' || nextDue == null ? null : calendarDate(nextDue)
  if (!name || name.length > 100 || !given || (nextDue != null && nextDue !== '' && !due)) return null
  return {
    vaccineKey: key, vaccineName: name, dateGiven: given, nextDue: due,
    vetName: vetName?.trim() || null, notes: notes?.trim() || null,
  }
}

router.get('/vaccinations', async (req, res) => {
  const data = await prisma.vaccination.findMany({
    where: { petId: req.pet.id }, orderBy: [{ dateGiven: 'desc' }, { id: 'desc' }],
  })
  res.json({ data, ...vaccinationGuide(req.pet.species), today: new Date().toISOString().slice(0, 10) })
})

async function write(req, res) {
  const { recordId } = req.params
  const id = Number(recordId)
  if (recordId !== undefined && (!/^\d+$/.test(recordId) || id <= 0 || id > 2147483647)) return notFound(res)
  const deleting = req.method === 'DELETE'
  const values = deleting ? null : vaccinationData(req.body)
  if (!deleting && !values) return res.status(400).json({ code: 'INVALID_VACCINATION', message: 'Enter a vaccine and valid dates.' })

  const petId = req.pet.id
  try {
    const data = await changeAnimal(petId, async tx => {
      const where = { id, petId }
      if (deleting) return tx.vaccination.delete({ where })
      if (values.vaccineKey) {
        const { species } = await tx.pet.findUniqueOrThrow({ where: { id: petId }, select: { species: true } })
        if (!vaccinationGuide(species).options.includes(values.vaccineKey)) {
          const previous = recordId === undefined ? null : await tx.vaccination.findUniqueOrThrow({ where, select: { vaccineKey: true } })
          if (previous?.vaccineKey !== values.vaccineKey) {
            throw Object.assign(new Error('Vaccine does not match this animal.'), { code: 'INVALID_VACCINE_OPTION' })
          }
        }
      }
      if (recordId === undefined) return tx.vaccination.create({ data: { ...values, petId } })
      return tx.vaccination.update({ where, data: values })
    })
    res.status(recordId === undefined ? 201 : 200).json({ data })
  } catch (error) {
    if (error.code === 'P2025') return notFound(res)
    if (error.code === 'INVALID_VACCINE_OPTION') return res.status(400).json({ code: error.code, message: error.message })
    throw error
  }
}

router.post('/vaccinations', write)
router.put('/vaccinations/:recordId', write)
router.delete('/vaccinations/:recordId', write)

export default router
