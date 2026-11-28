import express from 'express'
import prisma from '../lib/prisma.js'
import { parseTime } from '../lib/parseTime.js'
import { requiredText } from '../lib/careInput.js'

const router = express.Router()
const repeatDays = new Set(['daily', 'mon', 'tue', 'wed', 'thu', 'fri', 'sat', 'sun'])
const reminderTypes = new Set(['feeding', 'medication', 'vet', 'grooming', 'other'])
const missingDays = { code: 'INVALID_REMINDER_DAYS', message: 'Select at least one valid reminder day.' }
const invalidTime = { code: 'INVALID_REMINDER_TIME', message: 'Enter a valid reminder time.' }
const validDays = days => Array.isArray(days) && days.length > 0 && days.every(day => repeatDays.has(day))

function reminderInput({ title, type, remindAt, days, isActive }, creating = false) {
  if ((creating || title !== undefined) && (!requiredText(title) || title.trim().length > 100)) {
    return { error: { code: 'INVALID_REMINDER_TITLE', message: 'Enter a reminder title of 100 characters or fewer.' } }
  }
  if ((creating || type !== undefined) && !reminderTypes.has(type)) {
    return { error: { code: 'INVALID_REMINDER_TYPE', message: 'Choose a valid reminder type.' } }
  }
  if (isActive !== undefined && typeof isActive !== 'boolean') {
    return { error: { code: 'INVALID_REMINDER_ACTIVE', message: 'Set the reminder to active or paused.' } }
  }
  if ((creating || days !== undefined) && !validDays(days)) return { error: missingDays }
  const parsedTime = parseTime(remindAt)
  if (parsedTime === null || (creating && parsedTime === undefined)) return { error: invalidTime }
  return { data: { title: title?.trim(), type, remindAt: parsedTime, days, isActive } }
}

// CREATE a reminder for specific pet
router.post('/reminders', async (req, res) => {
  const { error, data } = reminderInput(req.body ?? {}, true)
  if (error) return res.status(400).json(error)

  try {
    const newReminder = await prisma.reminder.create({
      data: { ...data, petId: req.pet.id }
    })

    res.status(201).json({ data: newReminder })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET all reminders for specific pet
router.get('/reminders', async (req, res) => {

  try {
    const allReminders = await prisma.reminder.findMany({
      where: {
        petId: req.pet.id
      },
      orderBy: { createdAt: 'desc' }
    })

    res.json({ data: allReminders })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET a specific reminder for specific pet
router.get('/reminders/:reminderId', async (req, res) => {
  try {
    const reminder = await prisma.reminder.findUnique({
      where: {
        id: parseInt(req.params.reminderId),
        petId: req.pet.id
      }
    })

    if (!reminder) return res.status(404).json({ message: 'Reminder not found!' })


    res.json({ data: reminder })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// UPDATE a reminder for specific pet
router.patch('/reminders/:reminderId', async (req, res) => {
  const { error, data } = reminderInput(req.body ?? {})
  if (error) return res.status(400).json(error)

  try {
    const updateReminder = await prisma.reminder.update({
      where: {
        id: parseInt(req.params.reminderId),
        petId: req.pet.id
      },
      data
    })

    res.json({ message: "Reminder successfully updated!", data: updateReminder })
  } catch (error) {
    console.error(error)
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Reminder not found!' })
    }
    res.status(500).json({ message: 'Something went wrong' })
  }
})

// DELETE a reminder for specific pet
router.delete('/reminders/:reminderId', async (req, res) => {
  try {
    await prisma.reminder.delete({
      where: {
        id: parseInt(req.params.reminderId),
        petId: req.pet.id
      }
    })

    res.json({ message: 'Reminder successfully deleted!' })
  } catch (error) {
    console.error(error)
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Reminder not found!' })
    }
    res.status(500).json({ message: 'Something went wrong' })
  }
})

export default router
