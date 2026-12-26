// Pure Timetable Core: time parsing/formatting, schema normalization, chronological sort & upsert

export const WEEK_TABS = [
  {idx: 1, label: "周一", short: "一"},
  {idx: 2, label: "周二", short: "二"},
  {idx: 3, label: "周三", short: "三"},
  {idx: 4, label: "周四", short: "四"},
  {idx: 5, label: "周五", short: "五"},
  {idx: 6, label: "周六", short: "六"},
  {idx: 0, label: "周日", short: "日"}
]

export const TIME_SLOTS = [
  "08:00-09:40",
  "10:00-11:40",
  "14:00-15:40",
  "16:00-17:40",
  "19:00-20:40"
]

export const COURSE_PRESETS = [
  "高等数学",
  "大学英语",
  "数据结构",
  "操作系统",
  "计算机网络",
  "语文",
  "数学",
  "英语",
  "物理",
  "体育",
  "实验课",
  "晚自习"
]

export const ROOM_PRESETS = ["教学楼", "实验楼", "综合楼", "图书馆", "操场"]

export const DURATION_PRESETS = [40, 45, 90, 100]

export function clampMin(m) {
  const n = Math.round(Number(m) || 0)
  return Math.max(0, Math.min(23 * 60 + 55, n))
}

function pad2(n) {
  return n < 10 ? "0" + n : String(n)
}

export function formatMin(totalMin) {
  const m = Math.max(0, Math.min(23 * 60 + 59, Math.round(Number(totalMin) || 0)))
  return pad2(Math.floor(m / 60)) + ":" + pad2(m % 60)
}

export function formatTimeRange(startMin, endMin) {
  const s = clampMin(startMin)
  const e = Math.max(Math.min(23 * 60 + 59, s + 5), Math.min(23 * 60 + 59, Math.round(Number(endMin) || s + 45)))
  return formatMin(s) + "-" + formatMin(e)
}

function parseSingleClock(raw) {
  const s = String(raw || "").trim().replace(/[：.]/g, ":")
  let m = s.match(/^(\d{1,2}):(\d{1,2})$/)
  if (!m) {
    const digits = s.match(/^(\d{2})(\d{2})$/)
    if (digits) m = digits
  }
  if (!m) return -1
  const hh = Number(m[1])
  const mm = Number(m[2])
  if (isNaN(hh) || isNaN(mm) || hh < 0 || hh > 23 || mm < 0 || mm > 59) return -1
  return hh * 60 + mm
}

export function parseTimeRange(raw) {
  const s = String(raw || "")
    .trim()
    .replace(/[\u2014\u2013~～至到]/g, "-")
    .replace(/[：]/g, ":")
  if (!s) return null
  const parts = s.split("-").map((p) => p.trim()).filter(Boolean)
  if (parts.length >= 2) {
    const startMin = parseSingleClock(parts[0])
    const endMin = parseSingleClock(parts[1])
    if (startMin < 0 || endMin < 0) return null
    const safeEnd = endMin > startMin ? endMin : Math.min(23 * 60 + 59, startMin + 45)
    return {startMin, endMin: safeEnd, time: formatTimeRange(startMin, safeEnd)}
  }
  if (parts.length === 1) {
    const startMin = parseSingleClock(parts[0])
    if (startMin < 0) return null
    const endMin = Math.min(23 * 60 + 59, startMin + 45)
    return {startMin, endMin, time: formatTimeRange(startMin, endMin)}
  }
  return null
}

export function createEmptyTimetable() {
  return {0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: []}
}

export function normalizeCourseItem(item) {
  if (!item || typeof item !== "object") return null
  const name = String(item.name || "").trim().slice(0, 24)
  if (!name) return null
  const parsed = parseTimeRange(item.time)
  const time = parsed ? parsed.time : String(item.time || "08:00-09:40").trim().slice(0, 20)
  const room = String(item.room || "").trim().slice(0, 24)
  return {time, name, room}
}

export function sortClasses(list) {
  const arr = Array.isArray(list) ? list.slice() : []
  arr.sort((a, b) => {
    const pa = parseTimeRange(a && a.time)
    const pb = parseTimeRange(b && b.time)
    if (pa && pb && pa.startMin !== pb.startMin) return pa.startMin - pb.startMin
    if (pa && pb && pa.endMin !== pb.endMin) return pa.endMin - pb.endMin
    return String((a && a.time) || "").localeCompare(String((b && b.time) || ""))
  })
  return arr
}

export function normalizeTimetable(raw) {
  const out = createEmptyTimetable()
  if (!raw || typeof raw !== "object") return out
  for (let d = 0; d < 7; d++) {
    const src = Array.isArray(raw) ? raw[d] : raw[d] || raw[String(d)]
    if (!Array.isArray(src)) continue
    const clean = []
    for (let i = 0; i < src.length; i++) {
      const it = normalizeCourseItem(src[i])
      if (it) clean.push(it)
    }
    out[d] = sortClasses(clean)
  }
  return out
}

export function getDayLabel(dayIdx) {
  for (let i = 0; i < WEEK_TABS.length; i++) {
    if (WEEK_TABS[i].idx === dayIdx) return WEEK_TABS[i].label
  }
  return "周一"
}

export function upsertCourse(ttData, opts) {
  const o = opts || {}
  const data = normalizeTimetable(ttData)
  const item = normalizeCourseItem({name: o.name, room: o.room, time: o.time})
  if (!item) return {ok: false, reason: "empty_name", data}

  const editingIdx = typeof o.editingIdx === "number" ? o.editingIdx : -1
  const origDay = Math.max(0, Math.min(6, Number(o.origDay) || 0))
  const rawDays = Array.isArray(o.targetDays) ? o.targetDays : [origDay]
  const days = []
  for (let i = 0; i < rawDays.length; i++) {
    const d = Number(rawDays[i])
    if (d >= 0 && d <= 6 && days.indexOf(d) < 0) days.push(d)
  }
  if (!days.length) days.push(origDay)

  if (editingIdx >= 0) {
    const targetDay = days[0]
    const origArr = data[origDay].slice()
    if (editingIdx >= origArr.length) return {ok: false, reason: "stale_index", data}
    origArr.splice(editingIdx, 1)
    data[origDay] = sortClasses(origArr)
    const dstArr = data[targetDay].slice()
    dstArr.push(item)
    data[targetDay] = sortClasses(dstArr)
    return {ok: true, edited: true, targetDay, count: 1, item, data}
  }

  for (let i = 0; i < days.length; i++) {
    const d = days[i]
    const arr = data[d].slice()
    arr.push({time: item.time, name: item.name, room: item.room})
    data[d] = sortClasses(arr)
  }
  return {ok: true, edited: false, targetDay: days[0], count: days.length, item, data}
}
