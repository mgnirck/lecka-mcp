import { createRequire } from 'module'
const require = createRequire(import.meta.url)
const REGIONS = require('../config/regions.json')

// Every region that sells Lecka through a store or distributor.
export const REGION_CODES = Object.keys(REGIONS).filter(k => REGIONS[k].type !== 'international')

export const REGION_DESCRIPTION =
  'Country where the athlete buys: ' +
  REGION_CODES.map(k => `${k} = ${REGIONS[k].label}`).join(', ') +
  '. Defaults to us.'

export function currencyFor(region) {
  return REGIONS[region]?.currency ?? 'USD'
}
