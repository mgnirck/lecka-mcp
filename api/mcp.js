import { toolDef as getProductsDef, run as runGetProducts } from '../tools/get-products.js'
import { toolDef as calculateFuelingDef, run as runCalculateFueling } from '../tools/calculate-fueling.js'
import { toolDef as getNutritionDef, run as runGetNutrition } from '../tools/get-nutrition.js'
import { logToolCall } from '../lib/db-log.js'

const TOOLS = [getProductsDef, calculateFuelingDef, getNutritionDef]
const RUNNERS = {
  get_products: runGetProducts,
  calculate_fueling_plan: runCalculateFueling,
  get_nutrition_data: runGetNutrition,
}

// Newest first. We answer with the client's version when we support it.
const SUPPORTED_PROTOCOL_VERSIONS = ['2025-11-25', '2025-06-18', '2025-03-26', '2024-11-05']

const INSTRUCTIONS = `Lecka makes real-food energy gels and bars for endurance sports.
Use calculate_fueling_plan whenever someone asks what or how much to eat or drink during a race or long session (carbs per hour, number of gels, sodium, fluid, avoiding bonking). Ask only for what is missing among race type, goal time and body weight; use defaults for the rest.
Present the targets first, then the schedule, then the products, and share cart_url and planner_url as links.
Targets are general guidance, not medical advice: suggest testing the plan in training before race day.`

function ok(id, result) {
  return { jsonrpc: '2.0', id, result }
}

function err(id, code, message) {
  return { jsonrpc: '2.0', id, error: { code, message } }
}

async function handleOne(request) {
  const { method, params, id } = request

  // Notifications (no id) need no response
  if (id === undefined) return null

  if (method === 'initialize') {
    const requested = params?.protocolVersion
    const protocolVersion = SUPPORTED_PROTOCOL_VERSIONS.includes(requested)
      ? requested
      : SUPPORTED_PROTOCOL_VERSIONS[0]
    return ok(id, {
      protocolVersion,
      capabilities: { tools: {} },
      serverInfo: {
        name: 'lecka',
        title: 'Lecka Race Fueling',
        version: '1.1.0',
        websiteUrl: 'https://plan.getlecka.com',
      },
      instructions: INSTRUCTIONS,
    })
  }

  if (method === 'ping') {
    return ok(id, {})
  }

  if (method === 'tools/list') {
    return ok(id, { tools: TOOLS })
  }

  if (method === 'tools/call') {
    const runner = RUNNERS[params?.name]
    if (!runner) {
      return ok(id, {
        content: [{ type: 'text', text: `Unknown tool: ${params?.name}` }],
        isError: true,
      })
    }
    const toolName = params.name
    const args = params.arguments ?? {}
    const start = Date.now()
    try {
      const result = await runner(args)
      logToolCall({
        tool: toolName,
        args,
        region: args.region ?? null,
        race_type: args.race_type ?? null,
        error: false,
        duration_ms: Date.now() - start,
      })
      return ok(id, { content: [{ type: 'text', text: JSON.stringify(result, null, 2) }] })
    } catch (e) {
      logToolCall({
        tool: toolName,
        args,
        region: args.region ?? null,
        race_type: args.race_type ?? null,
        error: true,
        error_message: e?.message ?? String(e),
        duration_ms: Date.now() - start,
      })
      return ok(id, { content: [{ type: 'text', text: `Error: ${e.message}` }], isError: true })
    }
  }

  return err(id, -32601, `Method not found: ${method}`)
}

export default async function handler(req, res) {
  // Browser-based MCP clients and inspectors need CORS.
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'POST, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'Content-Type, Accept, Mcp-Protocol-Version, Mcp-Session-Id')

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  // Stateless server: no SSE stream to open, so GET is not offered.
  if (req.method !== 'POST') {
    res.setHeader('Allow', 'POST, OPTIONS')
    res.status(405).json(err(null, -32000, 'Method not allowed'))
    return
  }

  const body = req.body
  const isBatch = Array.isArray(body)
  const requests = isBatch ? body : [body]

  const responses = (await Promise.all(requests.map(handleOne))).filter(Boolean)

  if (responses.length === 0) {
    res.status(204).end()
    return
  }

  res.status(200).json(isBatch ? responses : responses[0])
}
