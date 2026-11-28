const companionSource = {
  title: 'WSAVA 2024 Vaccination Guidelines for Dogs and Cats',
  url: 'https://doi.org/10.1111/jsap.13718',
}

const cattleSource = {
  title: 'Punjab Livestock Disease Surveillance Plan 2025–26',
  url: 'https://adrspunjab.gov.pk/images/pdfdoc/Livestock%20Disease%20Surveillance%20Plan%202025-26.pdf',
}

const vaccines = {
  canineDistemper: { name: 'Canine distemper', covers: ['canineDistemper'] },
  canineAdenovirus: { name: 'Canine adenovirus', covers: ['canineAdenovirus'] },
  canineParvovirus: { name: 'Canine parvovirus', covers: ['canineParvovirus'] },
  canineCombination: { name: 'Canine distemper, adenovirus and parvovirus', covers: ['canineDistemper', 'canineAdenovirus', 'canineParvovirus'] },
  felineParvovirus: { name: 'Feline parvovirus', covers: ['felineParvovirus'] },
  felineCalicivirus: { name: 'Feline calicivirus', covers: ['felineCalicivirus'] },
  felineHerpesvirus: { name: 'Feline herpesvirus-1', covers: ['felineHerpesvirus'] },
  felineCombination: { name: 'Feline parvovirus, calicivirus and herpesvirus-1', covers: ['felineParvovirus', 'felineCalicivirus', 'felineHerpesvirus'] },
  cattleFmd: { name: 'Foot-and-mouth disease', covers: ['cattleFmd'] },
  cattleHs: { name: 'Haemorrhagic septicaemia', covers: ['cattleHs'] },
}

const lists = {
  dog: { expected: vaccines.canineCombination.covers, combination: 'canineCombination', source: companionSource },
  cat: { expected: vaccines.felineCombination.covers, combination: 'felineCombination', source: companionSource },
  'dairy-cattle': { expected: ['cattleFmd', 'cattleHs'], source: cattleSource },
}

const catalogFor = species => Object.hasOwn(lists, species) ? lists[species] : null

export function vaccinationGuide(species) {
  const catalog = catalogFor(species)
  if (!catalog) return { options: [], expected: [], source: null }
  const { expected, combination, source } = catalog
  const keys = combination ? [...expected, combination] : expected
  return { options: keys, expected, source }
}

export function vaccinationName(key) {
  return Object.hasOwn(vaccines, key) ? vaccines[key].name : null
}

function normalizedName(value) {
  return String(value ?? '').normalize('NFKC').toLowerCase().replace(/[^\p{L}\p{N}]+/gu, ' ').trim()
}

export function missingVaccinations(species, records) {
  const { options, expected } = vaccinationGuide(species)
  if (!expected.length) return []
  const byName = new Map(options.map(key => [normalizedName(vaccines[key].name), key]))
  const covered = new Set()
  for (const item of records) {
    const key = item.vaccineKey ?? byName.get(normalizedName(item.vaccineName))
    if (!options.includes(key)) continue
    for (const category of vaccines[key].covers) covered.add(category)
  }
  return expected.filter(key => !covered.has(key))
}
