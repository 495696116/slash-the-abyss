export const CLIENT_ORACLE_TIMEOUT_MS = 10500
const DEFAULT_SERVER_TIMEOUT_MS = 6500
export function serverOracleTimeout(value) {
  if (value == null || String(value).trim() === '') return DEFAULT_SERVER_TIMEOUT_MS
  const ms = Number(value)
  return Number.isFinite(ms) ? Math.max(500, Math.min(8000, Math.trunc(ms))) : DEFAULT_SERVER_TIMEOUT_MS
}
