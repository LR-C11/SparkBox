/**
 * Pure-JS 1900-2100 Chinese Lunar Calendar, 24 Solar Terms, Stem-Branch,
 * Festivals, ISO Week Number, and Date Math Engine.
 */

// 1900-2100 compressed lunar year data (standard astronomical table)
const LUNAR_INFO = [
  0x04bd8, 0x04ae0, 0x0a570, 0x054d5, 0x0d260, 0x0d950, 0x16554, 0x056a0, 0x09ad0, 0x055d2,
  0x04ae0, 0x0a5b6, 0x0a4d0, 0x0d250, 0x1d255, 0x0b540, 0x0d6a0, 0x0ada2, 0x095b0, 0x14977,
  0x04970, 0x0a4b0, 0x0b4b5, 0x06a50, 0x06d40, 0x1ab54, 0x02b60, 0x09570, 0x052f2, 0x04970,
  0x06566, 0x0d4a0, 0x0ea50, 0x06e95, 0x05ad0, 0x02b60, 0x186e3, 0x092e0, 0x1c8d7, 0x0c950,
  0x0d4a0, 0x1d8a6, 0x0b550, 0x056a0, 0x1a5b4, 0x025d0, 0x092d0, 0x0d2b2, 0x0a950, 0x0b557,
  0x06ca0, 0x0b550, 0x15355, 0x04da0, 0x0a5b0, 0x14573, 0x052b0, 0x0a9a8, 0x0e950, 0x06aa0,
  0x0aea6, 0x0ab50, 0x04b60, 0x0aae4, 0x0a570, 0x05260, 0x0f263, 0x0d950, 0x05b57, 0x056a0,
  0x096d0, 0x04dd5, 0x04ad0, 0x0a4d0, 0x0d4d4, 0x0d250, 0x0d558, 0x0b540, 0x0b6a0, 0x195a6,
  0x095b0, 0x049b0, 0x0a974, 0x0a4b0, 0x0b27a, 0x06a50, 0x06d40, 0x0af46, 0x0ab60, 0x09570,
  0x04af5, 0x04970, 0x064b0, 0x074a3, 0x0ea50, 0x06b58, 0x05ac0, 0x0ab60, 0x096d5, 0x092e0,
  0x0c960, 0x0d954, 0x0d4a0, 0x0da50, 0x07552, 0x056a0, 0x0abb7, 0x025d0, 0x092d0, 0x0cab5,
  0x0a950, 0x0b4a0, 0x0baa4, 0x0ad50, 0x055d9, 0x04ba0, 0x0a5b0, 0x15176, 0x052b0, 0x0a930,
  0x07954, 0x06aa0, 0x0ad50, 0x05b52, 0x04b60, 0x0a6e6, 0x0a4e0, 0x0d260, 0x0ea65, 0x0d530,
  0x05aa0, 0x076a3, 0x096d0, 0x04afb, 0x04ad0, 0x0a4d0, 0x1d0b6, 0x0d250, 0x0d520, 0x0dd45,
  0x0b5a0, 0x056d0, 0x055b2, 0x049b0, 0x0a577, 0x0a4b0, 0x0aa50, 0x1b255, 0x06d20, 0x0ada0,
  0x14b63, 0x09370, 0x049f8, 0x04970, 0x064b0, 0x168a6, 0x0ea50, 0x06b20, 0x1a6c4, 0x0aae0,
  0x0a2e0, 0x0d2e3, 0x0c960, 0x0d557, 0x0d4a0, 0x0da50, 0x05d55, 0x056a0, 0x0a6d0, 0x055d4,
  0x052d0, 0x0a9b8, 0x0a950, 0x0b4a0, 0x0b6a6, 0x0ad50, 0x055a0, 0x0aba4, 0x0a5b0, 0x052b0,
  0x0b273, 0x06930, 0x07337, 0x06aa0, 0x0ad50, 0x14b55, 0x04b60, 0x0a570, 0x054e4, 0x0d160,
  0x0e968, 0x0d520, 0x0daa0, 0x16aa6, 0x056d0, 0x04ae0, 0x0a9d4, 0x0a2d0, 0x0d150, 0x0f252,
  0x0d520
]

const STEMS = ["甲", "乙", "丙", "丁", "戊", "己", "庚", "辛", "壬", "癸"]
const BRANCHES = ["子", "丑", "寅", "卯", "辰", "巳", "午", "未", "申", "酉", "戌", "亥"]
const ANIMALS = ["鼠", "牛", "虎", "兔", "龙", "蛇", "马", "羊", "猴", "鸡", "狗", "猪"]
const LUNAR_MONTHS = ["正", "二", "三", "四", "五", "六", "七", "八", "九", "十", "冬", "腊"]
const LUNAR_DAYS = [
  "初一", "初二", "初三", "初四", "初五", "初六", "初七", "初八", "初九", "初十",
  "十一", "十二", "十三", "十四", "十五", "十六", "十七", "十八", "十九", "二十",
  "廿一", "廿二", "廿三", "廿四", "廿五", "廿六", "廿七", "廿八", "廿九", "三十"
]
const WEEKDAYS = ["日", "一", "二", "三", "四", "五", "六"]

const SOLAR_TERMS = [
  "小寒", "大寒", "立春", "雨水", "惊蛰", "春分",
  "清明", "谷雨", "立夏", "小满", "芒种", "夏至",
  "小暑", "大暑", "立秋", "处暑", "白露", "秋分",
  "寒露", "霜降", "立冬", "小雪", "大雪", "冬至"
]

const SOLAR_TERM_INFO = [
  0, 21208, 42467, 63836, 85337, 107014,
  128867, 150921, 173149, 195551, 218072, 240693,
  263343, 285989, 308563, 331033, 353350, 375494,
  397447, 419210, 440795, 462224, 483532, 504758
]

const SOLAR_FESTIVALS = {
  "01-01": "元旦",
  "02-14": "情人节",
  "03-08": "妇女节",
  "03-12": "植树节",
  "04-01": "愚人节",
  "05-01": "劳动节",
  "05-04": "青年节",
  "06-01": "儿童节",
  "07-01": "建党节",
  "08-01": "建军节",
  "09-10": "教师节",
  "10-01": "国庆节",
  "10-24": "程序员节",
  "12-25": "圣诞节"
}

const LUNAR_FESTIVALS = {
  "1-1": "春节",
  "1-15": "元宵",
  "2-2": "龙抬头",
  "5-5": "端午",
  "7-7": "七夕",
  "7-15": "中元",
  "8-15": "中秋",
  "9-9": "重阳",
  "12-8": "腊八",
  "12-23": "小年"
}

function leapMonth(y) {
  return LUNAR_INFO[y - 1900] & 0xf
}

function leapDays(y) {
  if (leapMonth(y)) {
    return (LUNAR_INFO[y - 1900] & 0x10000) ? 30 : 29
  }
  return 0
}

function monthDays(y, m) {
  return (LUNAR_INFO[y - 1900] & (0x10000 >> m)) ? 30 : 29
}

function lunarYearDays(y) {
  let sum = 348
  const code = LUNAR_INFO[y - 1900]
  for (let mask = 0x8000; mask > 0x8; mask >>= 1) {
    sum += (code & mask) ? 1 : 0
  }
  return sum + leapDays(y)
}

export function getSolarTerm(year, month, day) {
  const mIdx = (month - 1) * 2
  const base = Date.UTC(1900, 0, 6, 2, 5)
  for (let k = 0; k < 2; k++) {
    const idx = mIdx + k
    const ms = 31556925974.7 * (year - 1900) + SOLAR_TERM_INFO[idx] * 60000 + base
    const d = new Date(ms)
    if (d.getUTCDate() === day) {
      return SOLAR_TERMS[idx]
    }
  }
  return ""
}

export function solarToLunar(year, month, day) {
  const safeYear = Math.max(1900, Math.min(2100, year))
  const baseDate = Date.UTC(1900, 0, 31)
  const targetDate = Date.UTC(safeYear, month - 1, day)
  let offset = Math.floor((targetDate - baseDate) / 86400000)

  if (offset < 0) {
    // 1899 己亥年 腊月大 (30天): 1900-01-01 = 腊月初一, 1900-01-30 = 腊月三十 (除夕)
    const lDay = Math.max(1, Math.min(30, 31 + offset))
    const dayText = LUNAR_DAYS[lDay - 1] || "初一"
    const solarTerm = getSolarTerm(safeYear, month, day)
    const mmStr = month < 10 ? "0" + month : "" + month
    const ddStr = day < 10 ? "0" + day : "" + day
    let festival = ""
    if (lDay === 30) festival = "除夕"
    else if (LUNAR_FESTIVALS[`12-${lDay}`]) festival = LUNAR_FESTIVALS[`12-${lDay}`]
    else if (SOLAR_FESTIVALS[`${mmStr}-${ddStr}`]) festival = SOLAR_FESTIVALS[`${mmStr}-${ddStr}`]
    return {
      lunarYear: 1899,
      lunarMonth: 12,
      lunarDay: lDay,
      isLeap: false,
      ganZhi: "己亥",
      animal: "猪",
      monthText: "腊月",
      dayText,
      shortText: festival || solarTerm || (lDay === 1 ? "腊月" : dayText),
      festival,
      solarTerm
    }
  }

  let lYear = 1900
  let temp = 0
  for (lYear = 1900; lYear < 2101 && offset > 0; lYear++) {
    temp = lunarYearDays(lYear)
    offset -= temp
  }
  if (offset < 0) {
    offset += temp
    lYear--
  }

  const leap = leapMonth(lYear)
  let isLeap = false
  let lMonth = 1
  for (lMonth = 1; lMonth < 13 && offset > 0; lMonth++) {
    if (leap > 0 && lMonth === leap + 1 && !isLeap) {
      lMonth--
      isLeap = true
      temp = leapDays(lYear)
    } else {
      temp = monthDays(lYear, lMonth)
    }
    if (isLeap && lMonth === leap + 1) {
      isLeap = false
    }
    offset -= temp
  }

  if (offset === 0 && leap > 0 && lMonth === leap + 1) {
    if (isLeap) {
      isLeap = false
    } else {
      isLeap = true
      lMonth--
    }
  }
  if (offset < 0) {
    offset += temp
    lMonth--
  }

  const lDay = offset + 1
  const ganZhi = STEMS[(lYear - 4) % 10] + BRANCHES[(lYear - 4) % 12]
  const animal = ANIMALS[(lYear - 4) % 12]
  const monthText = (isLeap ? "闰" : "") + LUNAR_MONTHS[lMonth - 1] + "月"
  const dayText = LUNAR_DAYS[lDay - 1] || "初一"
  const solarTerm = getSolarTerm(safeYear, month, day)

  const mmStr = month < 10 ? "0" + month : "" + month
  const ddStr = day < 10 ? "0" + day : "" + day
  const lunarKey = `${lMonth}-${lDay}`
  let festival = ""
  if (!isLeap && lMonth === 12 && lDay === monthDays(lYear, 12)) {
    festival = "除夕"
  } else if (!isLeap && LUNAR_FESTIVALS[lunarKey]) {
    festival = LUNAR_FESTIVALS[lunarKey]
  } else if (SOLAR_FESTIVALS[`${mmStr}-${ddStr}`]) {
    festival = SOLAR_FESTIVALS[`${mmStr}-${ddStr}`]
  }

  const shortText = festival || solarTerm || (lDay === 1 ? monthText : dayText)

  return {
    lunarYear: lYear,
    lunarMonth: lMonth,
    lunarDay: lDay,
    isLeap,
    ganZhi,
    animal,
    monthText,
    dayText,
    shortText,
    festival,
    solarTerm
  }
}

export function getDaysInMonth(year, month) {
  return new Date(year, month, 0).getDate()
}

export function getIsoWeekNumber(dateObj) {
  const d = new Date(Date.UTC(dateObj.getFullYear(), dateObj.getMonth(), dateObj.getDate()))
  const dayNum = d.getUTCDay() || 7
  d.setUTCDate(d.getUTCDate() + 4 - dayNum)
  const yearStart = new Date(Date.UTC(d.getUTCFullYear(), 0, 1))
  return Math.ceil((((d - yearStart) / 86400000) + 1) / 7)
}

export function getWeekdayText(year, month, day) {
  const w = new Date(year, month - 1, day).getDay()
  return "星期" + WEEKDAYS[w]
}

export function buildMonthCells(year, month, todayYear, todayMonth, todayDay) {
  const firstDow = new Date(year, month - 1, 1).getDay()
  const totalDays = getDaysInMonth(year, month)
  const cells = []
  for (let i = 0; i < firstDow; i++) {
    cells.push({empty: true, day: 0, sub: "", isToday: false, isHighlight: false})
  }
  for (let d = 1; d <= totalDays; d++) {
    const info = solarToLunar(year, month, d)
    cells.push({
      empty: false,
      day: d,
      sub: info.shortText,
      isToday: year === todayYear && month === todayMonth && d === todayDay,
      isHighlight: !!(info.festival || info.solarTerm),
      lunar: info
    })
  }
  while (cells.length % 7 !== 0) {
    cells.push({empty: true, day: 0, sub: "", isToday: false, isHighlight: false})
  }
  return cells
}

export function diffDays(y1, m1, d1, y2, m2, d2) {
  const t1 = Date.UTC(y1, m1 - 1, d1)
  const t2 = Date.UTC(y2, m2 - 1, d2)
  return Math.round((t2 - t1) / 86400000)
}

export function addDays(y, m, d, delta) {
  const dt = new Date(Date.UTC(y, m - 1, d + delta))
  return {
    year: dt.getUTCFullYear(),
    month: dt.getUTCMonth() + 1,
    day: dt.getUTCDate(),
    weekday: "星期" + WEEKDAYS[dt.getUTCDay()],
    lunar: solarToLunar(dt.getUTCFullYear(), dt.getUTCMonth() + 1, dt.getUTCDate())
  }
}

export function formatDateStr(y, m, d) {
  return `${y}-${m < 10 ? "0" + m : m}-${d < 10 ? "0" + d : d}`
}

export function parseDateStr(str) {
  const parts = String(str || "").split("-")
  if (parts.length !== 3) return null
  const y = parseInt(parts[0], 10)
  const m = parseInt(parts[1], 10)
  const d = parseInt(parts[2], 10)
  if (isNaN(y) || isNaN(m) || isNaN(d)) return null
  return {year: y, month: m, day: d}
}
