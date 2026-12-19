/**
 * SparkBox Body Battery & Local Health Summary Engine
 * Pure ES module: synthesizes local wake/first-open rhythm, MoodPress emotions,
 * hydration & drink timing, caffeine pharmacokinetics, breathing, habits & focus.
 * Informational only — NOT a medical device.
 */

import {formatDateStr} from "./lunar.js"
import {scoreSingleMood} from "./mood.js"
import {evaluateCaffeineState, formatTimeHM, isSameLocalDay} from "./caffeine.js"

export const DAILY_ACTIVITY_KEY = "daily_activity"
export const BREATHE_STATS_KEY = "breathe_stats"

function clamp(v, lo, hi) {
  return v < lo ? lo : v > hi ? hi : v
}

export function localDateKey(ms) {
  const d = new Date(typeof ms === "number" && !isNaN(ms) ? ms : Date.now())
  return formatDateStr(d.getFullYear(), d.getMonth() + 1, d.getDate())
}

export function recordDailyOpenEntry(existingList, nowMs) {
  const now = typeof nowMs === "number" && !isNaN(nowMs) ? nowMs : Date.now()
  const day = localDateKey(now)
  const src = Array.isArray(existingList) ? existingList : []
  const byDay = Object.create(null)
  for (let i = 0; i < src.length; i++) {
    const it = src[i]
    if (!it || typeof it.d !== "string" || !it.d) continue
    const fTs = Number(it.firstTs) || now
    const lTs = Number(it.lastTs) || fTs
    const opens = Math.max(1, Number(it.opens) || 1)
    if (!byDay[it.d]) {
      byDay[it.d] = {d: it.d, firstTs: fTs, lastTs: lTs, opens}
    } else {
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
  for (let i = 0; i < keys.length && i < 7; i++) {
    out.push(byDay[keys[i]])
  }
  return out
}

function fmtDelta(n) {
  const v = Math.round(Number(n) || 0)
  return v > 0 ? `+${v}` : String(v)
}

function statusFromDelta(d) {
  if (d >= 4) return "good"
  if (d <= -6) return "warn"
  return "neutral"
}

export function evaluateBodyBattery(input, nowMs) {
  const now = typeof nowMs === "number" && !isNaN(nowMs) ? nowMs : Date.now()
  const nowDate = new Date(now)
  const curHour = nowDate.getHours() + nowDate.getMinutes() / 60
  const todayKey = localDateKey(now)
  const src = input && typeof input === "object" ? input : {}

  // ==================== 1. 每日首次使用时间与清醒耗电 ====================
  const actList = Array.isArray(src.dailyActivity) ? src.dailyActivity : []
  let todayAct = null
  let lateNightDays = 0
  const trend7d = []
  for (let i = 0; i < actList.length && i < 7; i++) {
    const a = actList[i]
    if (!a || !a.d) continue
    const fTs = Number(a.firstTs) || 0
    if (a.d === todayKey) todayAct = a
    let hm = "--:--"
    let late = false
    if (fTs > 0) {
      const fd = new Date(fTs)
      const fh = fd.getHours() + fd.getMinutes() / 60
      hm = formatTimeHM(fTs)
      if (fh < 5.5) {
        late = true
        lateNightDays++
      }
    }
    trend7d.push({
      d: String(a.d).slice(5),
      hm,
      opens: Math.max(1, Number(a.opens) || 1),
      late
    })
  }

  let sleepDelta = 0
  let awakeText = "今日首次使用尚未记录"
  let sleepValText = "未记录"
  let sleepDetail = "将在每日首次打开应用时自动记录清醒节律"

  if (todayAct && Number(todayAct.firstTs) > 0) {
    const fTs = Number(todayAct.firstTs)
    const fDate = new Date(fTs)
    const fHour = fDate.getHours() + fDate.getMinutes() / 60
    const awakeH = clamp((now - fTs) / 3600000, 0, 20)
    const firstHM = formatTimeHM(fTs)
    awakeText = `今日首用 ${firstHM} · 已清醒 ${awakeH.toFixed(1)}h`
    sleepValText = `首用 ${firstHM}`

    let wakeBonus = 0
    let wakeNote = "作息较规律"
    if (fHour < 5.5) {
      wakeBonus = -16
      wakeNote = "凌晨用表，疑似熬夜"
    } else if (fHour <= 9.0) {
      wakeBonus = 8
      wakeNote = "早起作息规律"
    } else if (fHour <= 11.0) {
      wakeBonus = 2
      wakeNote = "作息平稳"
    } else if (fHour <= 14.0) {
      wakeBonus = -4
      wakeNote = "起床偏晚"
    } else {
      wakeBonus = 0
      wakeNote = "午后首次启用"
    }

    const drain = -Math.min(34, Math.round(awakeH * 2.0))
    const nightPenalty = curHour >= 23 || curHour < 5 ? -8 : 0
    const streakPenalty = lateNightDays >= 2 ? -4 : 0
    sleepDelta = wakeBonus + drain + nightPenalty + streakPenalty
    sleepDetail = `${wakeNote}，日间自然消耗 ${Math.abs(drain)} 分` +
      (nightPenalty < 0 ? "，深夜时段耗电加快" : "") +
      (streakPenalty < 0 ? `，近7日有${lateNightDays}天凌晨活跃` : "")
  } else if (curHour >= 23 || curHour < 5) {
    sleepDelta = -10
    sleepValText = "深夜时段"
    sleepDetail = "当前已进入深夜，建议减少用屏尽快休息"
  }

  // ==================== 2. 静心轨迹心情与压力 ====================
  const moods = Array.isArray(src.moodRecords) ? src.moodRecords : []
  const todayMoods = []
  const recent24Moods = []
  for (let i = 0; i < moods.length; i++) {
    const m = moods[i]
    if (!m) continue
    const ts = Number(m.ts) || 0
    if (ts > 0 && isSameLocalDay(ts, now)) todayMoods.push(m)
    if (ts > 0 && now - ts >= 0 && now - ts <= 24 * 3600000) recent24Moods.push(m)
  }

  const activeMoods = todayMoods.length > 0 ? todayMoods : recent24Moods
  let moodDelta = 0
  let moodValText = "未记录"
  let moodDetail = "点此前往静心轨迹记一笔今日心情"
  let hasStressTag = false

  if (activeMoods.length > 0) {
    let sum = 0
    const latestTypes = Array.isArray(activeMoods[0].types) ? activeMoods[0].types : []
    for (let i = 0; i < activeMoods.length; i++) {
      sum += scoreSingleMood(activeMoods[i])
      const tsArr = Array.isArray(activeMoods[i].types) ? activeMoods[i].types : []
      for (let j = 0; j < tsArr.length; j++) {
        const nm = tsArr[j]
        if (nm === "疲惫" || nm === "焦虑" || nm === "压力") hasStressTag = true
      }
    }
    const avgMood = Math.round(sum / activeMoods.length)
    const weight = todayMoods.length > 0 ? 1 : 0.6
    let rawDelta = 0
    if (avgMood >= 75) rawDelta = 10
    else if (avgMood >= 60) rawDelta = 4
    else if (avgMood >= 45) rawDelta = -3
    else if (avgMood >= 30) rawDelta = -10
    else rawDelta = -16
    if (hasStressTag && todayMoods.length > 0) rawDelta -= 4
    moodDelta = Math.round(rawDelta * weight)
    const tagPreview = latestTypes.slice(0, 2).join("、") || "已记录"
    moodValText = `${avgMood}分 · ${tagPreview}`
    moodDetail =
      todayMoods.length > 0
        ? `今日 ${todayMoods.length} 条记录，情绪均分 ${avgMood}` + (hasStressTag ? "（含疲惫/压力标签）" : "")
        : `近24h情绪均分 ${avgMood}，今日尚未打卡`
  }

  // ==================== 3. 饮水量与喝水时间节律 ====================
  const waterGoal = Math.max(500, Number(src.waterGoal) || 2000)
  const wLog = src.waterLog && typeof src.waterLog === "object" ? src.waterLog : null
  const waterMl = wLog && wLog.date === todayKey ? Math.max(0, Number(wLog.ml) || 0) : 0
  const rawDrinkLogs = wLog && wLog.date === todayKey && Array.isArray(wLog.logs) ? wLog.logs : []
  const drinkLogs = rawDrinkLogs.filter((x) => x && Number(x.ts) > 0 && Number(x.ml) > 0)
  drinkLogs.sort((a, b) => Number(a.ts) - Number(b.ts))

  const dayProg = clamp((curHour - 7) / 14, 0.15, 1.0)
  const expectedMl = Math.round(waterGoal * dayProg)
  const waterRatio = waterMl / Math.max(1, expectedMl)

  let waterDelta = 0
  let waterValText = `${waterMl}/${waterGoal}ml`
  let waterDetail = ""
  let drinkGapHours = -1

  if (waterRatio >= 0.9) {
    waterDelta = 8
    waterDetail = "今日饮水充足，跟得上日间补水节奏"
  } else if (waterRatio >= 0.6) {
    waterDelta = 3
    waterDetail = `已完成目标 ${Math.round((waterMl / waterGoal) * 100)}%，可再适当补水`
  } else if (waterRatio >= 0.25) {
    waterDelta = -4
    waterDetail = `当前补水偏少（此时建议约 ${expectedMl}ml）`
  } else if (curHour >= 10) {
    waterDelta = -9
    waterDetail = `今日饮水明显不足，建议尽快喝 250ml 温水`
  } else {
    waterDelta = 0
    waterDetail = "清晨刚开始，喝杯温水唤醒代谢"
  }

  if (drinkLogs.length > 0) {
    const firstDrink = drinkLogs[0]
    const lastDrink = drinkLogs[drinkLogs.length - 1]
    drinkGapHours = Math.max(0, (now - Number(lastDrink.ts)) / 3600000)
    const spanHours = (Number(lastDrink.ts) - Number(firstDrink.ts)) / 3600000
    const lastHM = formatTimeHM(Number(lastDrink.ts))
    if (drinkLogs.length >= 3 && spanHours >= 3) {
      waterDelta += 3
      waterDetail += ` · 分次饮水规律（最近 ${lastHM}）`
    } else if (drinkGapHours >= 3.5 && curHour >= 9 && curHour <= 22) {
      waterDelta -= 4
      waterDetail += ` · 距上次喝水(${lastHM})已 ${drinkGapHours.toFixed(1)}h`
    } else {
      waterDetail += ` · 最近喝水 ${lastHM}`
    }
    const lastD = new Date(Number(lastDrink.ts))
    if (lastD.getHours() + lastD.getMinutes() / 60 >= 22.5 && Number(lastDrink.ml) >= 300) {
      waterDelta -= 1
      waterDetail += "（睡前单次饮水偏多）"
    }
  }

  // ==================== 4. 咖啡因代谢负荷 ====================
  const caffPrefs = src.caffeinePrefs && typeof src.caffeinePrefs === "object" ? src.caffeinePrefs : {}
  const sleepThresh = Math.max(10, Number(caffPrefs.sleepThresholdMg) || 50)
  const caffState = evaluateCaffeineState(src.caffeineLog || [], now, {
    halfLifeHours: Number(caffPrefs.halfLifeHours) || 5,
    sleepThresholdMg: sleepThresh
  })

  let caffDelta = 0
  let caffValText = `残留 ${caffState.activeMg}mg`
  let caffDetail = "今日暂无咖啡因负荷"

  if (caffState.activeMg === 0 && caffState.todayTotalMg === 0) {
    caffDelta = 0
    caffValText = "0mg"
    caffDetail = "无咖啡因残留，夜间恢复无干扰"
  } else if (caffState.todayTotalMg > 400 || caffState.activeMg >= 260) {
    caffDelta = -14
    caffDetail = `今日已摄入 ${caffState.todayTotalMg}mg，负荷过重易致心悸与透支`
  } else if (curHour >= 19 && caffState.activeMg > sleepThresh) {
    caffDelta = -10
    caffDetail = `晚间残留 ${caffState.activeMg}mg 高于入睡阈值，${caffState.sleepText}`
  } else if (caffState.activeMg >= 140) {
    caffDelta = -3
    caffDetail = `体内残留偏高，注意补水并避免继续叠加`
  } else if (caffState.activeMg >= 25 && curHour < 17) {
    caffDelta = 4
    caffDetail = `日间适量提神（今日 ${caffState.todayTotalMg}mg），${caffState.sleepText}`
  } else {
    caffDelta = 1
    caffDetail = `代谢平稳，${caffState.sleepText}`
  }

  // ==================== 5. 呼吸引导、打卡与专注负荷 ====================
  const bStat = src.breatheStats && typeof src.breatheStats === "object" ? src.breatheStats : null
  const breatheCycles = bStat && bStat.date === todayKey ? Math.max(0, Number(bStat.cycles) || 0) : 0

  const habits = Array.isArray(src.habits) ? src.habits : []
  let habitDone = 0
  for (let i = 0; i < habits.length; i++) {
    if (habits[i] && habits[i].lastDate === todayKey) habitDone++
  }

  const pomoStat = src.pomoStats && typeof src.pomoStats === "object" ? src.pomoStats : null
  const pomoDone = pomoStat && pomoStat.date === todayKey ? Math.max(0, Number(pomoStat.count) || 0) : 0

  let recDelta = 0
  const recNotes = []
  if (breatheCycles > 0) {
    const bPts = Math.min(10, breatheCycles * 2)
    recDelta += bPts
    recNotes.push(`呼吸 ${breatheCycles} 轮`)
  }
  if (habits.length > 0 && habitDone > 0) {
    const ratio = habitDone / habits.length
    recDelta += ratio >= 1 ? 6 : ratio >= 0.5 ? 4 : 2
    recNotes.push(`打卡 ${habitDone}/${habits.length}`)
  }
  if (pomoDone >= 6) {
    recDelta -= 5
    recNotes.push(`专注 ${pomoDone} 番茄(偏累)`)
  } else if (pomoDone >= 1) {
    recDelta += 2
    recNotes.push(`专注 ${pomoDone} 番茄`)
  }

  const recValText = recNotes.length > 0 ? recNotes.join(" · ") : "未记录"
  const recDetail =
    recNotes.length > 0
      ? `今日已完成 ${recNotes.join("、")}` + (pomoDone >= 6 ? "，高强度专注后记得起身舒展" : "，有助于稳住身心节律")
      : "做 2 轮呼吸引导或完成日常打卡可为电量回血"

  // ==================== 综合汇总 ====================
  const rawScore = 80 + sleepDelta + moodDelta + waterDelta + caffDelta + recDelta
  const score = clamp(Math.round(rawScore), 5, 100)

  let level = "steady"
  let levelLabel = "电量平稳"
  let levelColor = "#7dd3fc"
  let summary = "精力处于中等平稳区间，保持补水与间歇放松。"

  if (score >= 80) {
    level = "peak"
    levelLabel = "精力充沛"
    levelColor = "#19ce79"
    summary = "身心状态饱满，适合推进重要任务或适度运动。"
  } else if (score >= 60) {
    level = "good"
    levelLabel = "状态良好"
    levelColor = "#2b86ff"
    summary = "整体状态在线，按节奏补水休息可稳住全天电量。"
  } else if (score >= 40) {
    level = "steady"
    levelLabel = "电量平稳"
    levelColor = "#7dd3fc"
    summary = "电量已有一定消耗，建议放慢节奏适当休整。"
  } else if (score >= 20) {
    level = "low"
    levelLabel = "精力偏低"
    levelColor = "#ff9f1a"
    summary = "疲劳信号较明显，减少额外负荷并尽快补充休息。"
  } else {
    level = "rest"
    levelLabel = "急需休整"
    levelColor = "#ff4545"
    summary = "身体电量见底，请放下任务闭目休息或早点入睡。"
  }

  const factors = [
    {
      id: "sleep",
      name: "作息与清醒时长",
      valueText: sleepValText,
      delta: sleepDelta,
      deltaText: fmtDelta(sleepDelta),
      status: statusFromDelta(sleepDelta),
      detail: sleepDetail,
      page: "/pages/timeleft"
    },
    {
      id: "mood",
      name: "静心轨迹心情",
      valueText: moodValText,
      delta: moodDelta,
      deltaText: fmtDelta(moodDelta),
      status: statusFromDelta(moodDelta),
      detail: moodDetail,
      page: "/pages/mood"
    },
    {
      id: "water",
      name: "饮水与时间节律",
      valueText: waterValText,
      delta: waterDelta,
      deltaText: fmtDelta(waterDelta),
      status: statusFromDelta(waterDelta),
      detail: waterDetail,
      page: "/pages/water"
    },
    {
      id: "caffeine",
      name: "咖啡因代谢负荷",
      valueText: caffValText,
      delta: caffDelta,
      deltaText: fmtDelta(caffDelta),
      status: statusFromDelta(caffDelta),
      detail: caffDetail,
      page: "/pages/caffeine"
    },
    {
      id: "recovery",
      name: "放松、打卡与专注",
      valueText: recValText,
      delta: recDelta,
      deltaText: fmtDelta(recDelta),
      status: statusFromDelta(recDelta),
      detail: recDetail,
      page: "/pages/breathe"
    }
  ]

  // Prioritized personalized tips
  const tips = []
  if (waterDelta <= -4 || drinkGapHours >= 3.5) {
    tips.push("现在喝一杯 200-250ml 温水，并在「饮水记录」打卡回血。")
  }
  if (caffDelta <= -10) {
    tips.push("今日咖啡因残留偏高，今晚避免再饮含咖啡因饮品并多喝水促代谢。")
  }
  if (moodDelta <= -6 || hasStressTag) {
    tips.push("检测到情绪压力或疲惫，建议打开「呼吸引导」做 3 轮 4-7-8 慢呼吸。")
  }
  if (sleepDelta <= -18 || curHour >= 23 || curHour < 5) {
    tips.push("清醒时长偏久或临近深夜，尽量放下屏幕提前准备入睡。")
  }
  if (activeMoods.length === 0) {
    tips.push("今日还未记录心情，去「静心轨迹」记一笔能让电量评估更贴合你。")
  }
  if (breatheCycles === 0 && tips.length < 3) {
    tips.push("午后抽空做 2 分钟箱式呼吸引导，可快速平稳心率与专注力。")
  }
  if (tips.length === 0) {
    tips.push("各项节律都很健康，继续保持规律饮水与按时休息。")
  }

  return {
    score,
    level,
    levelLabel,
    levelColor,
    summary,
    awakeText,
    factors,
    tips: tips.slice(0, 3),
    trend7d
  }
}
