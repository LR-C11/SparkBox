/**
 * SparkBox Caffeine Pharmacokinetics Engine (Pure JS, Zero Dependencies)
 * First-order exponential elimination model: C(t) = C0 * 0.5^(dt / halfLifeHours)
 * FDA healthy adult daily reference cap: 400 mg.
 */

export const DAILY_SAFE_MG = 400

export const CAFFEINE_DRINKS = [
  {id: "americano", name: "冰美式", desc: "中杯 135mg", mg: 135},
  {id: "latte", name: "拿铁", desc: "常规 100mg", mg: 100},
  {id: "espresso", name: "浓缩", desc: "单份 65mg", mg: 65},
  {id: "big_amer", name: "大杯美式", desc: "双份 180mg", mg: 180},
  {id: "milktea", name: "奶茶轻乳", desc: "中杯 75mg", mg: 75},
  {id: "tea", name: "绿茶乌龙", desc: "瓶装 45mg", mg: 45},
  {id: "cola", name: "可乐气泡", desc: "听装 35mg", mg: 35},
  {id: "redbull", name: "能量饮料", desc: "常规 80mg", mg: 80},
  {id: "monster", name: "强效功能", desc: "大罐 160mg", mg: 160}
]

export const HALF_LIFE_OPTIONS = [
  {label: "快 4h", hours: 4},
  {label: "标准 5h", hours: 5},
  {label: "慢 6h", hours: 6}
]

export const THRESHOLD_OPTIONS = [
  {label: "30mg", mg: 30},
  {label: "50mg", mg: 50},
  {label: "80mg", mg: 80}
]

export const TIME_OFFSET_OPTIONS = [
  {label: "刚刚", min: 0},
  {label: "30分前", min: 30},
  {label: "1时前", min: 60},
  {label: "2时前", min: 120}
]

function pad2(n) {
  return n < 10 ? "0" + n : String(n)
}

export function formatTimeHM(tsMs) {
  const d = new Date(tsMs)
  return `${pad2(d.getHours())}:${pad2(d.getMinutes())}`
}

export function isSameLocalDay(msA, msB) {
  const a = new Date(msA)
  const b = new Date(msB)
  return a.getFullYear() === b.getFullYear() && a.getMonth() === b.getMonth() && a.getDate() === b.getDate()
}

export function calcEntryRemaining(mg, intakeMs, nowMs, halfLifeHours) {
  const dose = Number(mg) || 0
  if (dose <= 0) return 0
  const hl = Math.max(1, Number(halfLifeHours) || 5)
  const dtHours = (nowMs - intakeMs) / 3600000
  if (dtHours < 0 || dtHours > 48) return 0
  return dose * Math.pow(0.5, dtHours / hl)
}

export function evaluateCaffeineState(entries, nowMs, opts) {
  const now = typeof nowMs === "number" && !isNaN(nowMs) ? nowMs : Date.now()
  const halfLife = Math.max(1, Number(opts && opts.halfLifeHours) || 5)
  const sleepThreshold = Math.max(10, Number(opts && opts.sleepThresholdMg) || 50)
  const list = Array.isArray(entries) ? entries : []

  let activeExact = 0
  let todayTotal = 0
  const recent = []

  for (let i = 0; i < list.length; i++) {
    const e = list[i]
    if (!e || typeof e.ts !== "number") continue
    const mg = Number(e.mg) || 0
    if (mg <= 0) continue
    const rem = calcEntryRemaining(mg, e.ts, now, halfLife)
    if (rem >= 0.5) {
      activeExact += rem
    }
    const isToday = isSameLocalDay(e.ts, now)
    if (isToday) {
      todayTotal += mg
    }
    if (now - e.ts >= 0 && now - e.ts <= 30 * 3600000) {
      recent.push({
        id: e.id,
        name: e.name || "饮品",
        mg,
        remMg: Math.round(rem),
        timeText: (isToday ? "" : "昨日 ") + formatTimeHM(e.ts),
        ts: e.ts
      })
    }
  }

  recent.sort((a, b) => b.ts - a.ts)

  const activeMg = Math.round(activeExact)
  let hoursToSleep = 0
  let sleepReadyMs = now
  let sleepText = "现在即可安心入睡"
  let sleepSubText = `体内低于 ${sleepThreshold}mg 入睡阈值`

  if (activeExact > sleepThreshold) {
    hoursToSleep = halfLife * (Math.log(activeExact / sleepThreshold) / Math.LN2)
    sleepReadyMs = now + Math.round(hoursToSleep * 3600000)
    const dayPrefix = isSameLocalDay(sleepReadyMs, now) ? "今日 " : "明日 "
    sleepText = `${dayPrefix}${formatTimeHM(sleepReadyMs)} 可安心入睡`
    sleepSubText = `约 ${hoursToSleep.toFixed(1)} 小时后降至 ${sleepThreshold}mg 以下`
  }

  let level = "safe"
  let levelLabel = "安心"
  if (todayTotal > DAILY_SAFE_MG || activeMg >= 260) {
    level = "over"
    levelLabel = "偏高注意"
  } else if (activeMg >= 140) {
    level = "high"
    levelLabel = "高唤醒"
  } else if (activeMg > sleepThreshold) {
    level = "awake"
    levelLabel = "提神中"
  }

  return {
    activeMg,
    todayTotalMg: Math.round(todayTotal),
    dailyPercent: Math.min(100, Math.round((todayTotal / DAILY_SAFE_MG) * 100)),
    activePercent: Math.min(100, Math.round((activeMg / 300) * 100)),
    level,
    levelLabel,
    hoursToSleep,
    sleepReadyMs,
    sleepText,
    sleepSubText,
    recentEntries: recent
  }
}
