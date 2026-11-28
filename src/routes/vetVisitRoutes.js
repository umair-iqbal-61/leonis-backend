import { changeAnimal } from '../quality/service.js'
import express from 'express'
import prisma from '../lib/prisma.js'
import { parseDate } from '../lib/parseDate.js'
import { optionalText, requiredText } from '../lib/careInput.js'

const router = express.Router()

function visitInput(input, creating = false) {
  const { reason, vetName, visitDate, nextVisit, notes } = input ?? {}
  if ((creating || reason !== undefined) && !requiredText(reason)) return { error: { code: 'VET_VISIT_REASON_REQUIRED', message: 'Enter a reason for the vet visit.' } }
  if (!optionalText(vetName) || !optionalText(notes)) return { error: { code: 'INVALID_VET_VISIT_TEXT', message: 'Enter vet name and notes as text.' } }
  const given = parseDate(visitDate)
  if (given === null || (creating && given === undefined)) return { error: { code: 'INVALID_VET_VISIT_DATE', message: 'Enter a valid visit date.' } }
  const followUp = nextVisit === null ? null : parseDate(nextVisit === '' ? undefined : nextVisit)
  if (nextVisit !== null && followUp === null) return { error: { code: 'INVALID_VET_FOLLOW_UP_DATE', message: 'Enter a valid next visit date.' } }
  return { data: { reason, vetName, visitDate: given, nextVisit: followUp, notes } }
}

// CREATE a vetvisit for specific pet
router.post('/vetvisits', async (req, res) => {
  const { error, data } = visitInput(req.body, true)
  if (error) return res.status(400).json(error)

  try {
    const newVetVisit = await changeAnimal(req.pet.id, tx => tx.vetVisit.create({
      data: { ...data, petId: req.pet.id }
    }))

    res.status(201).json({ data: newVetVisit })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET all vetvisits for specific pet
router.get('/vetvisits', async (req, res) => {

  try {
    const allVetVisits = await prisma.vetVisit.findMany({
      where: {
        petId: req.pet.id
      },
      orderBy: { createdAt: 'desc' }
    })

    res.json({ data: allVetVisits })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET a specific vetvisit for specific pet
router.get('/vetvisits/:vetVisitId', async (req, res) => {
  try {
    const vetVisit = await prisma.vetVisit.findUnique({
      where: {
        id: parseInt(req.params.vetVisitId),
        petId: req.pet.id
      }
    })

    if (!vetVisit) return res.status(404).json({ message: 'Vet visit not found!' })


    res.json({ data: vetVisit })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// UPDATE a vetvisit for specific pet
router.patch('/vetvisits/:vetVisitId', async (req, res) => {
  const { error, data } = visitInput(req.body)
  if (error) return res.status(400).json(error)

  try {
    const updateVetVisit = await changeAnimal(req.pet.id, tx => tx.vetVisit.update({
      where: {
        id: parseInt(req.params.vetVisitId),
        petId: req.pet.id
      },
      data
    }))

    res.json({ message: "Vet visit successfully updated!", data: updateVetVisit })
  } catch (error) {
    console.error(error)
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Vet visit not found!' })
    }
    res.status(500).json({ message: 'Something went wrong' })
  }
})

// DELETE a vetvisit for specific pet
router.delete('/vetvisits/:vetVisitId', async (req, res) => {
  try {
    await changeAnimal(req.pet.id, tx => tx.vetVisit.delete({
      where: {
        id: parseInt(req.params.vetVisitId),
        petId: req.pet.id
      }
    }))

    res.json({ message: 'Vet visit successfully deleted!' })
  } catch (error) {
    console.error(error)
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Vet visit not found!' })
    }
    res.status(500).json({ message: 'Something went wrong' })
  }
})

export default router
