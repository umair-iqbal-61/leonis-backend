import express from 'express'
import prisma from '../lib/prisma.js'
import cloudinary from '../lib/cloudinary.js'
import { petImageUpload } from '../lib/petImageUpload.js'
import { optionalText } from '../lib/careInput.js'

const router = express.Router()
const invalidTitle = { code: 'INVALID_PHOTO_TITLE', message: 'Enter a photo title of 120 characters or fewer.' }
const photoNotFound = res => res.status(404).json({ message: 'Photo not found!' })

function photoTitle(value) {
  if (!optionalText(value)) return undefined
  const title = value?.trim()
  return !title || title.length <= 120 ? title || null : undefined
}

function photoWhere(req) {
  const value = req.params.photoId
  if (!/^[1-9]\d{0,9}$/.test(value) || Number(value) > 2147483647) return null
  return { id: Number(value), petId: req.pet.id }
}

// ADD a photo to the pet
router.post('/photos', petImageUpload, async (req, res) => {
  const title = photoTitle(req.body?.title)
  if (title === undefined) return res.status(400).json(invalidTitle)
  try {
    const uploadResult = await new Promise((resolve, reject) => {
      const stream = cloudinary.uploader.upload_stream(
        { folder: 'pawpal' },
        (error, result) => error ? reject(error) : resolve(result)
      )
      stream.end(req.file.buffer)
    })

    const newPhoto = await prisma.photo.create({
      data: {
        url: uploadResult.secure_url,
        storageKey: uploadResult.public_id,
        title,
        size: req.file.size,
        petId: req.pet.id
      }
    })

    res.status(201).json({ data: newPhoto })
  } catch (error) {
    console.error(error)
    res.status(500).json({ message: "Something went wrong!" })
  }
})

// GET all photos for a pet
router.get('/photos', async (req, res) => {
  try {
    const allPhotos = await prisma.photo.findMany({
      where: {
        petId: req.pet.id
      }
    })

    res.json({ data: allPhotos })
  } catch (error) {
    console.error(error)
    res.status(500).json({ message: "Something went wrong!" })
  }
})

router.patch('/photos/:photoId', async (req, res) => {
  const where = photoWhere(req)
  if (!where) return photoNotFound(res)
  const title = photoTitle(req.body?.title)
  if (!Object.hasOwn(req.body ?? {}, 'title') || title === undefined) return res.status(400).json(invalidTitle)
  try {
    const data = await prisma.photo.update({ where, data: { title } })
    res.json({ data })
  } catch (error) {
    if (error.code === 'P2025') return photoNotFound(res)
    throw error
  }
})

// DELETE  a photo of a pet
router.delete('/photos/:photoId', async (req, res) => {
  const where = photoWhere(req)
  if (!where) return photoNotFound(res)
  const photo = await prisma.photo.findUnique({ where, select: { storageKey: true } })
  if (!photo) return photoNotFound(res)

  try {
    const reply = await cloudinary.uploader.destroy(photo.storageKey, { invalidate: true, timeout: 15_000 })
    // An earlier request can have removed the file before its database write completed.
    if (reply?.result !== 'ok' && reply?.result !== 'not found') throw new Error('Image deletion was not confirmed')
  } catch {
    console.warn('Leonis photo deletion could not be confirmed by image storage.')
    return res.status(502).json({ code: 'PHOTO_DELETE_UNAVAILABLE', message: 'The photo could not be removed. Please try again.' })
  }

  await prisma.photo.deleteMany({ where })
  res.json({ message: 'Photo successfully deleted!' })
})

export default router
