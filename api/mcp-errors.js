import { sql } from '@vercel/postgres'

const DEFAULT_LIMIT = 50
const MAX_LIMIT = 500

export default async function handler(req, res) {
  res.setHeader('Access-Control-Allow-Origin', '*')
  res.setHeader('Access-Control-Allow-Methods', 'GET, OPTIONS')
  res.setHeader('Access-Control-Allow-Headers', 'X-Admin-Password')

  if (req.method === 'OPTIONS') {
    res.status(204).end()
    return
  }

  if (req.method !== 'GET') {
    res.status(405).json({ error: 'Method not allowed' })
    return
  }

  const adminPassword = process.env.ADMIN_PASSWORD
  if (!adminPassword || req.headers['x-admin-password'] !== adminPassword) {
    res.status(401).json({ error: 'Unauthorized' })
    return
  }

  const requested = parseInt(req.query?.limit, 10)
  const limit = Number.isFinite(requested) && requested > 0
    ? Math.min(requested, MAX_LIMIT)
    : DEFAULT_LIMIT
  const tool = typeof req.query?.tool === 'string' && req.query.tool ? req.query.tool : null

  // to_jsonb(t) keeps this working before and after the error_message migration.
  const { rows } = await sql`
    SELECT t.tool, t.params, t.called_at, to_jsonb(t)->>'error_message' AS error_message
    FROM mcp_tool_calls t
    WHERE t.error
      AND (${tool}::text IS NULL OR t.tool = ${tool})
    ORDER BY t.called_at DESC
    LIMIT ${limit}
  `

  res.status(200).json({ count: rows.length, limit, errors: rows })
}
