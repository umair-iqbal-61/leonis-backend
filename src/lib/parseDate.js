export function parseDate(value) {
  if (value === undefined) return undefined
  if (typeof value !== 'string') return null

  const parts = /^(\d{4})-(\d{1,2})-(\d{1,2})(.*)$/.exec(value)
  if (!parts) return null
  const [, year, month, day, time] = parts
  if (year === '0000') return null
  const calendar = `${year}-${month.padStart(2, '0')}-${day.padStart(2, '0')}`
  const date = new Date(calendar)
  if (!Number.isFinite(date.getTime()) || date.toISOString().slice(0, 10) !== calendar) return null
  if (!time) return date

  if (!/^T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})?$/i.test(time)) return null
  const timestamp = new Date(calendar + time)
  return Number.isFinite(timestamp.getTime()) ? timestamp : null
}
