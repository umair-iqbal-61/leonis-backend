import { Prisma } from '../generated/prisma/client.ts'

const isText = value => typeof value === 'string' && !value.includes('\0')
export const requiredText = value => isText(value) && value.trim().length > 0
export const optionalText = value => value == null || isText(value)

export function positiveWeight(value) {
  if (typeof value === 'string') {
    if (!/^\+?(?:\d+(?:\.\d*)?|\.\d+)(?:e[+-]?\d+)?$/i.test(value)) return false
  } else if (typeof value !== 'number' || !Number.isFinite(value)) {
    return false
  }
  // Check the value PostgreSQL would store in Decimal(65,30).
  const amount = new Prisma.Decimal(value).toDecimalPlaces(30, Prisma.Decimal.ROUND_HALF_UP)
  return amount.gt(0) && amount.lt('1e35')
}
