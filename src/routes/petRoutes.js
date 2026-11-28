import { changeAnimal, createAnimal } from '../quality/service.js'
import express from 'express'
import prisma from '../lib/prisma.js'
import { optionalText, positiveWeight, requiredText } from '../lib/careInput.js'
import { listingSpecies as animalSpecies } from '../lib/listings.js'

const router = express.Router()
const genders = ['male', 'female', 'unknown']

function profileError({ name, species, gender, breed, age, weight, notes }, creating = false) {
  if ((creating || name !== undefined) && !requiredText(name)) return { code: 'ANIMAL_NAME_REQUIRED', message: 'Enter an animal name.' }
  if ((creating || species !== undefined) && !animalSpecies.includes(species)) return { code: 'INVALID_ANIMAL_SPECIES', message: 'Choose a supported animal species.' }
  if (gender != null && !genders.includes(gender)) return { code: 'INVALID_ANIMAL_GENDER', message: 'Choose male, female, or unknown for gender.' }
  if (age != null && (!Number.isInteger(age) || age < 0 || age > 2147483647)) return { code: 'INVALID_ANIMAL_AGE', message: 'Enter age as a non-negative whole number.' }
  if (weight != null && !positiveWeight(weight)) return { code: 'INVALID_WEIGHT', message: 'Enter a valid weight greater than zero.' }
  if (!optionalText(breed) || !optionalText(notes)) return { code: 'INVALID_ANIMAL_TEXT', message: 'Enter breed and notes as text.' }
}

// CREATE a pet
router.post('/pets', async (req, res) => {
  const { name, species, gender, breed, age, weight, notes } = req.body ?? {}
  const validationError = profileError({ name, species, gender, breed, age, weight, notes }, true)
  if (validationError) return res.status(400).json(validationError)

  try {
    const pet = await createAnimal(tx => tx.pet.create({
      data: {
        name,
        species,
        gender,
        breed,
        age,
        weight,
        notes,
        userId: req.user.userId
      }
    }))

    res.status(201).json({ data: pet })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET all pets
router.get('/pets', async (req, res) => {

  try {
    const pets = await prisma.pet.findMany({
      where: {
        userId: req.user.userId
      },
      orderBy: { createdAt: 'desc' }
    })

    res.json({ data: pets })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET a pet
router.get('/pets/:id', async (req, res) => {

  try {
    const pet = await prisma.pet.findUnique({
      where: {
        id: parseInt(req.params.id),
        userId: req.user.userId
      }
    })

    if (!pet) return res.status(404).json({ message: "Pet not found!" })

    res.json({ data: pet })
  } catch (error) {
    console.error(error)
    return res.status(500).json({ message: "Something went wrong!" })
  }

})

// UPDATE a pet
router.patch('/pets/:id', async (req, res) => {
  const { name, species, gender, breed, age, weight, notes } = req.body ?? {}
  const validationError = profileError({ name, species, gender, breed, age, weight, notes })
  if (validationError) return res.status(400).json(validationError)

  try {
    const updatePet = await changeAnimal(parseInt(req.params.id, 10), tx => tx.pet.update({
      where: {
        id: parseInt(req.params.id),
        userId: req.user.userId
      }, data: { name, species, gender, breed, age, weight, notes }
    }))

    res.json({ message: "Pet Successfully updated!", data: updatePet })
  } catch (error) {
    console.error(error)
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Pet not found!' })
    }
    res.status(500).json({ message: 'Something went wrong' })
  }
})

// DELETE a pet
router.delete('/pets/:id', async (req, res) => {
  try {

    await prisma.pet.delete({
      where: {
        id: parseInt(req.params.id),
        userId: req.user.userId
      }
    })

    res.json({ message: "Pet successfully deleted!" })

  } catch (error) {
    console.error(error)
    if (error.code === 'P2025') {
      return res.status(404).json({ message: 'Pet not found!' })
    }
    res.status(500).json({ message: 'Something went wrong' })
  }
})

export default router
