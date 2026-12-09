import { sql } from '@vercel/postgres'

const MAX_ERROR_MESSAGE_LENGTH = 1000

function sanitizeParams(toolName, args) {
  if (toolName === 'calculate_fueling_plan') {
    // weight_kg is personal health data — omit from logs
    const { weight_kg, ...safe } = args
    return safe
  }
  return args
}

// Logging must never affect the tool result. `sql` can throw synchronously
// (e.g. no connection string), and callers invoke this inside their try block,
// so a throw here would turn a successful call into a reported error.
export function logToolCall(entry) {
  try {
    insertToolCall(entry)
  } catch (e) {
    console.error('[db-log] could not log tool call:', e?.message)
  }
}

function insertToolCall({ tool, args, region, race_type, error, error_message, duration_ms }) {
  const params = JSON.stringify(sanitizeParams(tool, args ?? {}))
  const message = error_message ? String(error_message).slice(0, MAX_ERROR_MESSAGE_LENGTH) : null

  const insertFull = () => sql`
    INSERT INTO mcp_tool_calls (tool, params, region, race_type, error, error_message, duration_ms)
    VALUES (
      ${tool},
      ${params}::jsonb,
      ${region ?? null},
      ${race_type ?? null},
      ${error},
      ${message},
      ${duration_ms}
    )
  `
  const insertLegacy = () => sql`
    INSERT INTO mcp_tool_calls (tool, params, region, race_type, error, duration_ms)
    VALUES (
      ${tool},
      ${params}::jsonb,
      ${region ?? null},
      ${race_type ?? null},
      ${error},
      ${duration_ms}
    )
  `

  insertFull().catch(async (e) => {
    // 42703 = undefined_column: error_message doesn't exist yet. Add it (same
    // statements as scripts/migrate-mcp-usage.js, idempotent) and retry; if
    // that fails too, keep logging without the message.
    if (e?.code !== '42703') return
    try {
      await ensureErrorMessageColumn()
      await insertFull()
    } catch {
      await insertLegacy()
    }
  }).catch(() => {})
}

let columnMigration = null
function ensureErrorMessageColumn() {
  columnMigration ??= (async () => {
    await sql`ALTER TABLE mcp_tool_calls ADD COLUMN IF NOT EXISTS error_message TEXT`
    await sql`CREATE INDEX IF NOT EXISTS idx_mcp_tool_calls_errors ON mcp_tool_calls(called_at DESC) WHERE error`
  })().catch((e) => { columnMigration = null; throw e })
  return columnMigration
}
