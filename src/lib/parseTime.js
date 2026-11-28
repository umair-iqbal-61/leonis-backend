export function parseTime(value) {
  if (value === undefined) return undefined
  if (typeof value !== 'string') return null

  const timeOnly = /^(\d{1,2}):(\d{2})$/.exec(value)
  if (timeOnly && (Number(timeOnly[1]) > 23 || Number(timeOnly[2]) > 59)) return null
  if (!timeOnly && !/^\d{4}-\d{2}-\d{2}T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d+)?)?(?:Z|[+-]\d{2}:?\d{2})$/i.test(value)) return null
  const normalized = timeOnly ? `2026-06-01T${value.padStart(5, '0')}:00Z` : value

  const date = new Date(normalized)
  if (isNaN(date.getTime())) return null
  return date
}
