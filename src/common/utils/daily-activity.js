import {getJson, setJson} from "./storage"

const KEY = "daily_activity"

function pad2(n) {
  return n < 10 ? "0" + n : String(n)
}

function dayKey(ms) {
  const d = new Date(ms)
  return `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`
}

export function touchDailyFirstOpen(appDef, cb) {
  const now = Date.now()
  const day = dayKey(now)
  if (appDef && appDef._sbDailyOpenDay === day) {
    if (typeof cb === "function") cb(true)
    return
  }
  if (appDef) appDef._sbDailyOpenDay = day
  getJson(KEY, [], (arr) => {
    const src = Array.isArray(arr) ? arr : []
    const byDay = Object.create(null)
    for (let i = 0; i < src.length; i++) {
      const it = src[i]
      if (!it || typeof it.d !== "string" || !it.d) continue
      const fTs = Number(it.firstTs) || now
      const lTs = Number(it.lastTs) || fTs
      const opens = Math.max(1, Number(it.opens) || 1)
      if (!byDay[it.d]) byDay[it.d] = {d: it.d, firstTs: fTs, lastTs: lTs, opens}
      else {
        byDay[it.d].firstTs = Math.min(byDay[it.d].firstTs, fTs)
        byDay[it.d].lastTs = Math.max(byDay[it.d].lastTs, lTs)
        byDay[it.d].opens = Math.max(byDay[it.d].opens, opens)
      }
    }
    if (!byDay[day]) {
      byDay[day] = {d: day, firstTs: now, lastTs: now, opens: 1}
    } else {
      byDay[day].firstTs = Math.min(byDay[day].firstTs, now)
      byDay[day].lastTs = Math.max(byDay[day].lastTs, now)
      byDay[day].opens += 1
    }
    const keys = Object.keys(byDay).sort((a, b) => (a < b ? 1 : a > b ? -1 : 0))
    const out = []
    for (let i = 0; i < keys.length && i < 7; i++) out.push(byDay[keys[i]])
    setJson(KEY, out, cb)
  })
}
