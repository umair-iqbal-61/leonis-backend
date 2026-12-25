import express from 'express'
import cors from 'cors'
import 'dotenv/config'
import authRoutes from './src/routes/authRoutes.js'
import validateToken from './src/middleware/validateToken.js'
import petRoutes from './src/routes/petRoutes.js'
import verifyPetOwnership from './src/middleware/verifyPetOwnership.js'
import mealRoutes from './src/routes/mealRoutes.js'
import weightRoutes from './src/routes/weightRoutes.js'
import vetVisitRoutes from './src/routes/vetVisitRoutes.js'
import reminderRoutes from './src/routes/reminderRoutes.js'
import userAllRemindersRoute from './src/routes/userAllRemindersRoute.js'
import photoRoutes from './src/routes/photoRoutes.js'
import avatarRoutes from './src/routes/avatarRoutes.js'
import qualityRoutes from './src/routes/qualityRoutes.js'
import dairyRoutes from './src/routes/dairyRoutes.js'
import vaccinationRoutes from './src/routes/vaccinationRoutes.js'
import chatRoutes from './src/routes/chatRoutes.js'
import listingRoutes from './src/routes/listingRoutes.js'
import storeRoutes from './src/routes/storeRoutes.js'
import barnRoutes from './src/routes/barnRoutes.js'
import accountRoutes from './src/routes/accountRoutes.js'

const app = express()
const PORT = process.env.PORT || 7461
const proxyHops = Number(process.env.AUTH_TRUST_PROXY_HOPS ?? 0)
if (!Number.isInteger(proxyHops) || proxyHops < 0 || proxyHops > 10) throw new Error('AUTH_TRUST_PROXY_HOPS must be an integer from 0 to 10.')
if (proxyHops > 0) app.set('trust proxy', proxyHops)

app.use(cors({
  origin: ['https://leonis.umairiqbal.tech', 'https://pawpal.umairiqbal.tech', 'http://localhost:5173']
}))

app.use(express.json())

// Liveness only. Database, uploads and chat are checked separately at release.
app.get('/health', (req, res) => {
  res.set('Cache-Control', 'no-store').json({ status: 'ok' })
})

app.use('/api/auth', authRoutes)
app.use('/api/listings', listingRoutes)
app.use('/api/store', storeRoutes)
app.use('/api/barns', barnRoutes)
app.use('/api/account', accountRoutes)

app.use('/api', validateToken, petRoutes)

app.use('/api/pets/:petId', validateToken, verifyPetOwnership, mealRoutes)
app.use('/api/pets/:petId', validateToken, verifyPetOwnership, weightRoutes)
app.use('/api/pets/:petId', validateToken, verifyPetOwnership, vetVisitRoutes)
app.use('/api/pets/:petId', validateToken, verifyPetOwnership, reminderRoutes)

app.use('/api/pets/:petId', validateToken, verifyPetOwnership, photoRoutes)
app.use('/api/pets/:petId', validateToken, verifyPetOwnership, avatarRoutes)

app.use('/api/pets/:petId', validateToken, verifyPetOwnership, chatRoutes)
app.use('/api/pets/:petId', validateToken, verifyPetOwnership, dairyRoutes, vaccinationRoutes, qualityRoutes)

app.use('/api', validateToken, userAllRemindersRoute)

app.use((error, req, res, next) => {
  if (res.headersSent) return next(error)
  console.error(error)
  res.status(500).json({ message: 'Something went wrong!' })
})

app.listen(PORT, () => {
  console.log(`Server is listening on PORT ${PORT}`)
})
