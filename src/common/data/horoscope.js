export const ZODIACS = [
  {name: "白羊座", date: "3.21-4.19", elem: "火", ruler: "火星", start: 321, end: 419},
  {name: "金牛座", date: "4.20-5.20", elem: "土", ruler: "金星", start: 420, end: 520},
  {name: "双子座", date: "5.21-6.21", elem: "风", ruler: "水星", start: 521, end: 621},
  {name: "巨蟹座", date: "6.22-7.22", elem: "水", ruler: "月球", start: 622, end: 722},
  {name: "狮子座", date: "7.23-8.22", elem: "火", ruler: "太阳", start: 723, end: 822},
  {name: "处女座", date: "8.23-9.22", elem: "土", ruler: "水星", start: 823, end: 922},
  {name: "天秤座", date: "9.23-10.23", elem: "风", ruler: "金星", start: 923, end: 1023},
  {name: "天蝎座", date: "10.24-11.22", elem: "水", ruler: "冥王星", start: 1024, end: 1122},
  {name: "射手座", date: "11.23-12.21", elem: "火", ruler: "木星", start: 1123, end: 1221},
  {name: "摩羯座", date: "12.22-1.19", elem: "土", ruler: "土星", start: 1222, end: 119},
  {name: "水瓶座", date: "1.20-2.18", elem: "风", ruler: "天王星", start: 120, end: 218},
  {name: "双鱼座", date: "2.19-3.20", elem: "水", ruler: "海王星", start: 219, end: 320}
]

const LUCKY_COLORS = ["极光蓝", "薄荷绿", "暖阳橙", "曜石黑", "星云紫", "珊瑚红", "象牙白", "青瓷绿"]
const DO_TIPS = ["整理清单", "早睡半小时", "主动沟通", "复盘学习", "户外散步", "喝足温水", "推进核心任务", "尝试新事物"]
const AVOID_TIPS = ["熬夜刷屏", "冲动消费", "过度纠结", "拖延小事", "情绪化回复", "久坐不动", "盲目跟风", "空腹喝咖啡"]

// Real astronomical lunar phase calculation (epoch: 2000-01-06 18:14 UTC new moon, synodic month = 29.53058867 days)
export function getMoonPhase(dateObj) {
  const d = dateObj || new Date()
  const refMs = Date.UTC(2000, 0, 6, 18, 14, 0)
  const synodic = 29.53058867
  const diffDays = (d.getTime() - refMs) / 86400000
  let age = diffDays % synodic
  if (age < 0) age += synodic
  const frac = age / synodic
  const illum = Math.round(((1 - Math.cos(2 * Math.PI * frac)) / 2) * 100)
  let name = "新月"
  if (age < 1.85 || age >= 27.68) name = "新月 (朔)"
  else if (age < 5.54) name = "蛾眉月"
  else if (age < 9.23) name = "上弦月"
  else if (age < 12.92) name = "盈凸月"
  else if (age < 16.61) name = "满月 (望)"
  else if (age < 20.30) name = "亏凸月"
  else if (age < 23.99) name = "下弦月"
  else name = "残月"
  return {name, age: Number(age.toFixed(1)), illum}
}

// Real current solar zodiac sign for any calendar date
export function getSunZodiac(dateObj) {
  const d = dateObj || new Date()
  const md = (d.getMonth() + 1) * 100 + d.getDate()
  for (let i = 0; i < ZODIACS.length; i++) {
    const z = ZODIACS[i]
    if (z.start <= z.end) {
      if (md >= z.start && md <= z.end) return z
    } else if (md >= z.start || md <= z.end) {
      return z
    }
  }
  return ZODIACS[0]
}

export function getDailyHoroscope(zodiacIdx, dateObj) {
  const d = dateObj || new Date()
  const idx = ((zodiacIdx || 0) % 12 + 12) % 12
  const dayKey = d.getFullYear() * 10000 + (d.getMonth() + 1) * 100 + d.getDate()
  function hash(salt) {
    let x = ((dayKey ^ (idx * 2654435761)) + salt * 1013904223) >>> 0
    x = ((x >>> 16) ^ x) * 0x45d9f3b
    x = ((x >>> 16) ^ x) >>> 0
    return x
  }
  const overall = 3 + (hash(1) % 3)
  const love = 2 + (hash(2) % 4)
  const work = 2 + (hash(3) % 4)
  const wealth = 2 + (hash(4) % 4)
  const moon = getMoonPhase(d)
  const sunSign = getSunZodiac(d)
  return {
    zodiac: ZODIACS[idx],
    moon,
    sunSign,
    overall,
    love,
    work,
    wealth,
    overallPct: overall * 20,
    lovePct: love * 20,
    workPct: work * 20,
    wealthPct: wealth * 20,
    starArray: (n) => [1, 2, 3, 4, 5].map((v) => v <= n),
    luckyColor: LUCKY_COLORS[hash(5) % LUCKY_COLORS.length],
    luckyNum: (hash(6) % 9) + 1,
    doTip: DO_TIPS[hash(7) % DO_TIPS.length],
    avoidTip: AVOID_TIPS[hash(8) % AVOID_TIPS.length]
  }
}
