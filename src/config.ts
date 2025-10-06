export const PORT = Number(process.env.PORT || 3000)
export const MYSQL_HOST = process.env.MYSQL_HOST || 'localhost'
export const MYSQL_PORT = Number(process.env.MYSQL_PORT || 3306)
export const MYSQL_USER = process.env.MYSQL_USER || 'root'
export const MYSQL_PASSWORD = process.env.MYSQL_PASSWORD || ''
export const MYSQL_DB = process.env.MYSQL_DB || 'fbstar'
export const FBSTAR_FTTX_API_URL =
  process.env.FBSTAR_FTTX_API_URL || 'http://localhost:3000'
export const FBSTAR_FTTX_API_KEY =
  process.env.FBSTAR_FTTX_API_KEY || 'xxxxxxxxxxxxxxxx'
export const FBSTAR_FTTX_OFFLINE_LOOKBACK_MINUTES = Number(
  process.env.FBSTAR_FTTX_OFFLINE_LOOKBACK_MINUTES || 10,
)
export const FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MINUTES = Number(
  process.env.FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MINUTES || 10,
)
export const FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MARGIN_MINUTES = Number(
  process.env.FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MARGIN_MINUTES || 5,
)
