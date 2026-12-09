/**
 * normalize.js — turn the inputs AI assistants actually send into what the
 * engine accepts, instead of throwing.
 *
 * Most failed tool calls were input mismatches ("half-marathon", "ironman",
 * "trail", "cold", no weight, product names instead of IDs). The assistant
 * then retried, and every failed attempt counted as an error.
 *
 * Kept here, not in engine/: engine files are overwritten by the sync from
 * lecka-race-planner.
 *
 * Every function records what it assumed in `notes`, which the tools return as
 * `assumptions` so the assistant can tell the athlete.
 */

export const RACE_TYPES = [
  '5k', '10k', 'half_marathon', 'marathon',
  'ultra_50k', 'ultra_100k',
  'cycling',
  'triathlon_sprint', 'triathlon_olympic', 'triathlon_70_3', 'triathlon_140_6',
]

export const CONDITIONS = ['cool', 'mild', 'warm', 'hot', 'humid']

export const DEFAULT_WEIGHT_KG = 70

// Same boundaries as the planner (lecka-race-planner src/utils/form-helpers.js),
// so a distance is classified identically in both.
export function distanceToRaceType(km) {
  if (km < 7.5)  return '5k'
  if (km < 15.5) return '10k'
  if (km < 31.6) return 'half_marathon'
  if (km < 45)   return 'marathon'
  if (km < 75)   return 'ultra_50k'
  return 'ultra_100k'
}

const RACE_ALIASES = {
  // running
  '5km': '5k', parkrun: '5k',
  '10km': '10k',
  half: 'half_marathon', halfmarathon: 'half_marathon', half_marathon_run: 'half_marathon',
  '21k': 'half_marathon', '21km': 'half_marathon', '21_1k': 'half_marathon', '21_1km': 'half_marathon',
  full_marathon: 'marathon', '42k': 'marathon', '42km': 'marathon', '42_2k': 'marathon', '42_2km': 'marathon',
  road_marathon: 'marathon', trail_marathon: 'marathon',
  '50k': 'ultra_50k', '50km': 'ultra_50k', ultra50k: 'ultra_50k', ultra_50: 'ultra_50k', '50_mile': 'ultra_100k',
  '100k': 'ultra_100k', '100km': 'ultra_100k', ultra100k: 'ultra_100k', ultra_100: 'ultra_100k',
  '100_mile': 'ultra_100k', '100_miles': 'ultra_100k', '100mi': 'ultra_100k', ultra_100_mile: 'ultra_100k',
  // cycling
  bike: 'cycling', biking: 'cycling', cycle: 'cycling', road_cycling: 'cycling', road_bike: 'cycling',
  gravel: 'cycling', gravel_race: 'cycling', mtb: 'cycling', mountain_bike: 'cycling', mountain_biking: 'cycling',
  gran_fondo: 'cycling', granfondo: 'cycling', sportive: 'cycling', century: 'cycling', criterium: 'cycling',
  // triathlon
  sprint: 'triathlon_sprint', sprint_triathlon: 'triathlon_sprint', sprint_tri: 'triathlon_sprint',
  olympic: 'triathlon_olympic', olympic_triathlon: 'triathlon_olympic', olympic_tri: 'triathlon_olympic',
  standard_triathlon: 'triathlon_olympic',
  half_ironman: 'triathlon_70_3', ironman_70_3: 'triathlon_70_3', '70_3': 'triathlon_70_3', im70_3: 'triathlon_70_3',
  middle_distance_triathlon: 'triathlon_70_3', half_iron: 'triathlon_70_3',
  ironman: 'triathlon_140_6', full_ironman: 'triathlon_140_6', '140_6': 'triathlon_140_6', im: 'triathlon_140_6',
  ironman_140_6: 'triathlon_140_6', long_distance_triathlon: 'triathlon_140_6', full_iron: 'triathlon_140_6',
}

// Words that mean "a run of unknown length": classify by distance, else by time.
const GENERIC_RUN = new Set(['run', 'running', 'race', 'road_race', 'trail', 'trail_run', 'trail_running',
  'trail_race', 'ultra', 'ultramarathon', 'ultra_marathon', 'ultra_trail', 'skyrace', 'mountain_run', 'fell_run'])

function slug(v) {
  return String(v ?? '').trim().toLowerCase()
    .replace(/[.\s-]+/g, '_').replace(/[^a-z0-9_]/g, '').replace(/_+/g, '_').replace(/^_|_$/g, '')
}

// Rough classification from finish time when no distance is known.
function runTypeFromMinutes(min) {
  if (min >= 720) return 'ultra_100k'
  if (min >= 330) return 'ultra_50k'
  if (min >= 150) return 'marathon'
  if (min >= 75)  return 'half_marathon'
  if (min >= 35)  return '10k'
  return '5k'
}

function triTypeFromMinutes(min) {
  if (min >= 600) return 'triathlon_140_6'
  if (min >= 240) return 'triathlon_70_3'
  if (min >= 100) return 'triathlon_olympic'
  return 'triathlon_sprint'
}

/** "3:45", "3h45", "3h 45m", "225", 225 → minutes; NaN if unreadable. */
export function parseMinutes(v) {
  if (typeof v === 'number') return v
  const s = String(v ?? '').trim().toLowerCase()
  if (s === '') return NaN
  if (/^\d+(\.\d+)?$/.test(s)) return Number(s)
  const hm = s.match(/^(\d{1,3}):(\d{1,2})(?::(\d{1,2}))?$/)
  if (hm) return Number(hm[1]) * 60 + Number(hm[2]) + (hm[3] ? Number(hm[3]) / 60 : 0)
  const parts = s.match(/^(?:(\d+(?:\.\d+)?)\s*h(?:ours?|rs?)?)?\s*(?:(\d+)\s*m(?:in(?:utes?|s)?)?)?$/)
  if (parts && (parts[1] || parts[2])) return Number(parts[1] ?? 0) * 60 + Number(parts[2] ?? 0)
  return NaN
}

/** Number from 70, "70", "70kg", "154 lb" (lb → kg); NaN if unreadable. */
export function parseWeightKg(v) {
  if (typeof v === 'number') return v
  const m = String(v ?? '').trim().toLowerCase().match(/^(\d+(?:\.\d+)?)\s*(kg|kgs|kilos?|lb|lbs|pounds?)?$/)
  if (!m) return NaN
  const n = Number(m[1])
  return /^(l|p)/.test(m[2] ?? '') ? n / 2.20462 : n
}

/**
 * @returns {string} a valid race type
 * @throws only when nothing usable was given at all
 */
export function normalizeRaceType(raw, { goalMinutes, distanceKm }, notes) {
  const s = slug(raw)
  if (RACE_TYPES.includes(s)) return s

  let out = RACE_ALIASES[s]

  // "50k trail", "trail_50k", "100 mile ultra": pull a distance out of the text
  if (!out) {
    const m = s.match(/(\d+(?:_\d+)?)_?(k|km|mi|mile|miles)(?:_|$)/)
    if (m) {
      const n = Number(m[1].replace('_', '.'))
      const km = m[2].startsWith('m') ? n * 1.609 : n
      if (km > 0) out = distanceToRaceType(km)
    }
  }

  if (!out && s.includes('tri')) {
    out = Number(goalMinutes) > 0 ? triTypeFromMinutes(Number(goalMinutes)) : 'triathlon_olympic'
  }
  if (!out && (s.includes('cycl') || s.includes('bike'))) out = 'cycling'

  if (!out && (GENERIC_RUN.has(s) || s.includes('trail') || s.includes('ultra') || s.includes('run') || s === '')) {
    if (distanceKm > 0) out = distanceToRaceType(distanceKm)
    else if (Number(goalMinutes) > 0) out = runTypeFromMinutes(Number(goalMinutes))
  }

  // Unknown word but we know the distance: trust the distance
  if (!out && distanceKm > 0) out = distanceToRaceType(distanceKm)

  if (!out) {
    throw new Error(`Unknown race_type "${raw}". Use one of: ${RACE_TYPES.join(', ')}. For other races (trail, gravel, ultra) pass the closest type, or pass distance_km and it will be classified.`)
  }
  if (raw !== undefined && raw !== null && raw !== '') {
    notes.push(`race_type "${raw}" was treated as "${out}".`)
  } else {
    notes.push(`No race_type given; treated as "${out}" from the ${distanceKm > 0 ? 'distance' : 'goal time'}.`)
  }
  return out
}

const CONDITION_ALIASES = {
  cold: 'cool', chilly: 'cool', freezing: 'cool', winter: 'cool', cool_dry: 'cool',
  moderate: 'mild', temperate: 'mild', normal: 'mild', average: 'mild', mild_dry: 'mild', spring: 'mild', autumn: 'mild', fall: 'mild',
  warm_dry: 'warm',
  very_hot: 'hot', heat: 'hot', summer: 'hot', hot_dry: 'hot', dry_heat: 'hot',
  hot_humid: 'humid', hot_and_humid: 'humid', warm_humid: 'humid', tropical: 'humid', muggy: 'humid', humidity: 'humid',
}

export function normalizeConditions(raw, notes) {
  if (raw === undefined || raw === null || raw === '') return 'mild'
  const s = slug(raw)
  if (CONDITIONS.includes(s)) return s
  // A temperature: "28C", "28°C", "82F", 28
  const t = String(raw).trim().toLowerCase().match(/^(-?\d+(?:\.\d+)?)\s*°?\s*([cf])?$/)
  let out = CONDITION_ALIASES[s]
  if (!out && t) {
    const c = t[2] === 'f' ? (Number(t[1]) - 32) * 5 / 9 : Number(t[1])
    out = c < 15 ? 'cool' : c < 20 ? 'mild' : c <= 26 ? 'warm' : 'hot'
  }
  if (!out) {
    out = 'mild'
    notes.push(`conditions "${raw}" not recognised; used "mild". Valid: ${CONDITIONS.join(', ')}.`)
    return out
  }
  notes.push(`conditions "${raw}" was treated as "${out}".`)
  return out
}

// ── Products ──────────────────────────────────────────────────────────────────

const STOP = new Set(['lecka', 'the', 'a', 'and', 'with', 'flavour', 'flavor', 'energy'])

function tokens(v) {
  return slug(v).split('_').filter(t => t && !STOP.has(t))
}

/**
 * Find a product by ID, or loosely by name ("Lecka Banana Gel",
 * "ultra-gel-passion-fruit"). Returns { product, matchedBy } or throws with
 * the list of valid IDs so the assistant can retry correctly.
 */
export function resolveProduct(products, query) {
  const list = products.map(p => `${p.id} (${p.name})`).join(', ')
  if (query === undefined || query === null || String(query).trim() === '') {
    throw new Error(`product_id is required. Valid IDs: ${list}`)
  }
  const q = String(query).trim()
  const exact = products.find(p => p.id === q)
  if (exact) return { product: exact, matchedBy: 'id' }

  const qs = slug(q).replace(/_/g, '-')
  const bySlug = products.find(p => p.id === qs || slug(p.name).replace(/_/g, '-') === qs)
  if (bySlug) return { product: bySlug, matchedBy: 'name' }

  // Token overlap: every query word must appear in the product's id or name
  const qt = tokens(q)
  if (qt.length > 0) {
    const scored = products.map(p => {
      const pt = new Set([...tokens(p.id), ...tokens(p.name)])
      const hits = qt.filter(t => pt.has(t)).length
      return { p, hits, extra: pt.size - hits }
    }).filter(s => s.hits === qt.length)
    // Prefer the product with the fewest unmatched words (gel-banana over gel-variety-pack)
    scored.sort((a, b) => a.extra - b.extra)
    if (scored.length === 1 || (scored.length > 1 && scored[0].extra < scored[1].extra)) {
      return { product: scored[0].p, matchedBy: 'name' }
    }
    if (scored.length > 1) {
      throw new Error(`"${q}" matches several products: ${scored.map(s => s.p.id).join(', ')}. Pass one of these IDs.`)
    }
  }
  throw new Error(`Product not found: "${q}". Valid IDs: ${list}`)
}
