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

  sql`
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
  `.catch((e) => {
    // 42703 = undefined_column: the error_message migration hasn't run yet.
    // Fall back to the original insert so logging keeps working.
    if (e?.code !== '42703') return
    return sql`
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
  }).catch(() => {})
}
