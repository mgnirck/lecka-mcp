import { createRequire } from 'module'
import { REGION_CODES, currencyFor } from '../lib/regions.js'
const require = createRequire(import.meta.url)
import { resolveProduct } from './normalize.js'
const FALLBACK = require('../config/products.json')

const PRODUCTS_API = 'https://plan.getlecka.com/api/products'

export const toolDef = {
  name: 'get_nutrition_data',
  title: 'Lecka product nutrition facts',
  description: 'Returns full nutrition facts (carbs, sugars, sodium, potassium, caffeine), ingredients, third-party lab report and pricing by country for one Lecka product. Use the product ID from get_products.',
  annotations: { readOnlyHint: true, openWorldHint: false },
  inputSchema: {
    type: 'object',
    properties: {
      product_id: {
        type: 'string',
        description: 'The Lecka product ID from get_products (e.g. gel-banana). A product name is also accepted.',
      },
    },
    required: ['product_id'],
  },
}

export async function run(args) {
  const { product_id } = args

  let products
  try {
    const res = await fetch(PRODUCTS_API, { signal: AbortSignal.timeout(5000) })
    if (!res.ok) throw new Error(`API returned ${res.status}`)
    products = await res.json()
  } catch {
    products = FALLBACK
  }

  // Accepts IDs and names ("Lecka Banana Gel"); throws with the valid IDs otherwise
  const { product, matchedBy } = resolveProduct(products, product_id)

  const pricing = {}
  for (const region of REGION_CODES) {
    const variants = product.regions?.[region]?.variants ?? []
    if (variants.length > 0) {
      pricing[region] = variants.map(v => ({
        units_per_pack: v.units_per_pack,
        price: v.price,
        currency: currencyFor(region),
      }))
    }
  }

  return {
    ...(matchedBy === 'name' ? { note: `"${product_id}" matched product ID "${product.id}".` } : {}),
    id: product.id,
    name: product.name,
    type: product.type,
    carbs_per_unit: product.carbs_per_unit,
    sodium_per_unit: product.sodium_per_unit,
    energy_kcal_per_unit: product.energy_kcal_per_unit ?? null,
    fructose_per_unit: product.fructose_per_unit ?? null,
    glucose_per_unit: product.glucose_per_unit ?? null,
    sucrose_per_unit: product.sucrose_per_unit ?? null,
    potassium_per_unit: product.potassium_per_unit ?? null,
    magnesium_per_unit: product.magnesium_per_unit ?? null,
    caffeine: product.caffeine,
    caffeine_mg: product.caffeine_mg ?? 0,
    dual_transporter: product.dual_transporter ?? false,
    net_weight_g: product.net_weight_g ?? null,
    ideal_time: product.ideal_time ?? null,
    ingredients: product.ingredients ?? null,
    lab_report: product.lab_report ?? null,
    // Public PDF of the third-party lab report, when published (from plan.getlecka.com/api/products)
    lab_report_url: product.lab_report_url ?? null,
    lab_date: product.lab_date ?? null,
    pricing,
  }
}
