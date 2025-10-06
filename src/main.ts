import axios from 'axios'
import { pool } from './db'
import {
  FBSTAR_FTTX_API_KEY,
  FBSTAR_FTTX_API_URL,
  FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MARGIN_MINUTES,
  FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MINUTES,
  FBSTAR_FTTX_OFFLINE_LOOKBACK_MINUTES,
  PORT,
} from './config'
import { Hono } from 'hono'

const timeFormatter = Intl.DateTimeFormat('en-CA', {
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
  hour: '2-digit',
  minute: '2-digit',
  second: '2-digit',
  hour12: false,
})

function sleep(ms: number) {
  return new Promise((resolve) => setTimeout(resolve, ms))
}

async function getOnuInterfaceStatus(customerId: string) {
  try {
    const response = await axios.get(FBSTAR_FTTX_API_URL, {
      params: {
        customerID: customerId,
        commandName: 'ONUInterfaceStatus',
      },
      headers: {
        'X-Api-Key': FBSTAR_FTTX_API_KEY,
      },
    })
    return response.data
  } catch (error) {
    console.error('Error fetching ONU interface status:', error)
    return {}
  }
}

function getPhaseState(text: string): string {
  const re = /^\s*Phase state:\s*(.+)$/
  for (const line of text.split('\n')) {
    const m = line.match(re)
    if (m) return m[1]
  }
  return ''
}

function getLastOfflineCause(text: string): string {
  const lines = text.split('\n')
  const regex =
    /^\s*\d+\s+(\d\d\d\d-\d\d-\d\d \d\d:\d\d:\d\d)\s+(\d\d\d\d-\d\d-\d\d \d\d:\d\d:\d\d)\s+(\w+)/

  const records: string[] = []

  for (const line of lines) {
    const m = line.match(regex)
    if (m) {
      const [, , offline, cause] = m.map((s: string) => s.trim())
      if (offline !== '0000-00-00 00:00:00') {
        records.push(cause)
      }
    }
  }

  if (records.length === 0) return ''
  return records[records.length - 1]
}

async function getNotCheckedOfflineSubscribers() {
  const offlineCutoff = timeFormatter
    .format(
      new Date(Date.now() - FBSTAR_FTTX_OFFLINE_LOOKBACK_MINUTES * 60 * 1000),
    )
    .replace(',', '')
  const checkedCutoff = timeFormatter
    .format(
      new Date(
        Date.now() - FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MINUTES * 60 * 1000,
      ),
    )
    .replace(',', '')
  const sql = [
    'SELECT fos.subscriber_id subscriberId FROM fbstar_offline_subscriber fos',
    'LEFT JOIN fbstar_offline_subscriber_reason fosr',
    'ON fos.subscriber_id = fosr.subscriber_id',
    'WHERE fos.offline_check_time > ?',
    'AND ((fosr.offline_reason_check_time IS NULL) OR (fosr.offline_reason_check_time < ?))',
  ].join(' ')
  const subscriberIds: number[] = []
  try {
    const [rows] = (await pool.execute(sql, [
      offlineCutoff,
      checkedCutoff,
    ])) as any
    for (const { subscriberId } of rows) {
      subscriberIds.push(subscriberId)
    }
  } catch (error: any) {
    console.error(error)
  }
  return subscriberIds
}

async function getCircuitIds(subscriberIds: number[]) {
  const returnData = {}

  if (subscriberIds.length == 0) return {}

  const holder = subscriberIds.map(() => '?').join(',')
  const sql = [
    'SELECT cstl.custServId csid, TRIM(cstc.value) cid',
    'FROM CustomerServiceTechnicalCustom cstc',
    'LEFT JOIN CustomerServiceTechnicalLink cstl',
    'ON cstc.technicalType = "link"',
    'AND cstc.technicalTypeId =  cstl.id',
    'LEFT JOIN noc_fiber nf ON nf.id = cstl.foVendorId',
    'WHERE cstc.attribute = "Vendor CID"',
    'AND nf.vendorId IN (1)',
    `AND cstl.custServId IN (${holder})`,
  ].join(' ')
  try {
    const [rows] = (await pool.execute(sql, subscriberIds)) as any[]
    for (const { csid, cid } of rows) {
      if (!cid) continue
      returnData[`${csid}`] = cid
    }
  } catch (error: any) {
    console.error(error)
  }
  return returnData
}

async function monitorOfflineSubscribers() {
  while (true) {
    const subscriberIds = await getNotCheckedOfflineSubscribers()
    const cidMap = await getCircuitIds(subscriberIds)
    for (const csid in cidMap) {
      const cid = cidMap[csid]
      const onuStatus = await getOnuInterfaceStatus(cid)
      if (!onuStatus.result) continue
      const phase = getPhaseState(onuStatus.result[0].command_return)
      const cause =
        phase === 'working'
          ? ''
          : getLastOfflineCause(onuStatus.result[0].command_return)
      const sql = [
        'REPLACE INTO fbstar_offline_subscriber_reason',
        'SET subscriber_id = ?,',
        'circuit_id = ?,',
        'offline_reason = ?,',
        'offline_reason_check_time = ?',
      ].join(' ')
      const nowStr = timeFormatter.format(new Date()).replace(',', '')
      console.log(`${nowStr} ${csid} ${cid} ${cause}`)
      try {
        await pool.execute(sql, [
          Number(csid),
          cid,
          cause,
          timeFormatter.format(new Date()).replace(',', ''),
        ])
      } catch (error: any) {
        console.error(error)
      }
      await sleep(16000)
    }
    await sleep(16000)
  }
}

const app = new Hono()
app.get('/', (c) => {
  return c.json({ message: 'OK' })
})
app.get('/metrics', async (c) => {
  const metricLines: string[] = []
  const cutoff = timeFormatter
    .format(
      new Date(
        Date.now() -
          (FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MINUTES +
            FBSTAR_FTTX_OFFLINE_CHECK_PERIOD_MARGIN_MINUTES) *
            60 *
            1000,
      ),
    )
    .replace(',', '')
  const validCauses = ['DyingGasp', 'LOSi', 'LOS']
  const holder = validCauses.map(() => '?')
  const sql = [
    'SELECT subscriber_id csid, circuit_id cid, offline_reason cause',
    'FROM fbstar_offline_subscriber_reason',
    'WHERE offline_reason_check_time > ?',
    `AND offline_reason IN (${holder})`
  ].join(' ')
  try {
    const [rows] = (await pool.execute(sql, [cutoff, ...validCauses])) as any[]
    for (const { csid, cid, cause } of rows) {
      metricLines.push(`offline_subscriber{csid="${csid}",cid="${cid}",cause="${cause}",link="fs"} 1`)
    }
  } catch (error: any) {
    console.error(error)
  }
  return c.text(metricLines.join('\n'))
})
Bun.serve({
  port: PORT,
  fetch: app.fetch,
})

monitorOfflineSubscribers()
