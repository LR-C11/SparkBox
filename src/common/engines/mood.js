/**
 * 静心轨迹 (MoodPress) Core Engine
 * Pure ES module: emotion scoring, stability analysis, relief suggestions,
 * cause analysis, recent 3-day report & QR export codecs.
 */

export const MOOD_STORAGE_KEY = "mood_records"
export const MAX_MOOD_RECORDS = 60

export const MOOD_TYPES = [
  {name: "开心", score: 85, group: "pos", code: 1},
  {name: "喜爱", score: 82, group: "pos", code: 6},
  {name: "兴奋", score: 90, group: "pos", code: 8},
  {name: "自信", score: 88, group: "pos", code: 9},
  {name: "期待", score: 80, group: "pos", code: 10},
  {name: "满足", score: 75, group: "pos", code: 12},
  {name: "感动", score: 80, group: "pos", code: 14},
  {name: "平静", score: 70, group: "pos", code: 16},
  {name: "思考", score: 55, group: "neu", code: 5},
  {name: "惊讶", score: 60, group: "neu", code: 11},
  {name: "难过", score: 25, group: "neg", code: 2},
  {name: "生气", score: 15, group: "neg", code: 3},
  {name: "疲惫", score: 35, group: "neg", code: 4},
  {name: "焦虑", score: 20, group: "neg", code: 7},
  {name: "孤独", score: 30, group: "neg", code: 13},
  {name: "压力", score: 20, group: "neg", code: 15}
]

export const MOOD_PRESET_TEXTS = [
  {text: "非常开心", score: 92},
  {text: "热血沸腾", score: 90},
  {text: "充满活力", score: 88},
  {text: "今天心情不错", score: 78},
  {text: "心平气和", score: 75},
  {text: "若有所思", score: 65},
  {text: "感觉一般般", score: 50},
  {text: "忐忑不安", score: 40},
  {text: "很累想休息", score: 38},
  {text: "坐立不安", score: 35},
  {text: "有点不开心", score: 32},
  {text: "心情低落", score: 25}
]

const MOOD_MAP = Object.create(null)
for (let i = 0; i < MOOD_TYPES.length; i++) {
  MOOD_MAP[MOOD_TYPES[i].name] = MOOD_TYPES[i]
}

const TEXT_SCORE_MAP = Object.create(null)
for (let i = 0; i < MOOD_PRESET_TEXTS.length; i++) {
  TEXT_SCORE_MAP[MOOD_PRESET_TEXTS[i].text] = MOOD_PRESET_TEXTS[i].score
}

const WEEKDAYS = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"]

const RELIEF_BY_MOOD = {
  开心: [
    {title: "分享快乐", desc: "与朋友分享你的快乐，让好心情继续传递"},
    {title: "记录美好", desc: "写下今天让你开心的细节，留住这份记忆"},
    {title: "感恩练习", desc: "心里默念 3 件今天值得感谢的小事"}
  ],
  喜爱: [
    {title: "培养爱好", desc: "留出片刻投入热爱的事，滋养内心"},
    {title: "记录感受", desc: "记下让你心动或投入的瞬间与原因"},
    {title: "分享热爱", desc: "和同好交流想法，收获更多共鸣"}
  ],
  兴奋: [
    {title: "转化为行动", desc: "趁精力充沛推进一件想做已久的小目标"},
    {title: "享受当下", desc: "尽情感受这份活力，不必刻意压抑"},
    {title: "节奏微调", desc: "临睡前可做 2 分钟慢呼吸帮身心平稳下来"}
  ],
  自信: [
    {title: "推进目标", desc: "借这份笃定完成今天最重要的一项任务"},
    {title: "记录成就", desc: "把带来成就感的时刻存下来，低谷时回看"},
    {title: "帮助他人", desc: "用你的经验支持身边的人，收获正向循环"}
  ],
  期待: [
    {title: "拆解计划", desc: "为期待的事情列 1-2 个可执行的小步骤"},
    {title: "准备行动", desc: "提前准备好所需物品或信息，安心迎接"},
    {title: "享受过程", desc: "把等待的时光也当作旅程的一部分"}
  ],
  满足: [
    {title: "慢品当下", desc: "放慢节奏，充分体会此刻的安稳与充实"},
    {title: "感恩时刻", desc: "肯定自己近期的努力，给自己一个小鼓励"},
    {title: "分享暖意", desc: "把这份踏实传递给关心你的家人或朋友"}
  ],
  感动: [
    {title: "表达感谢", desc: "向让你感到温暖的人发一句真诚的谢谢"},
    {title: "珍藏片段", desc: "把这份触动记进笔记，成为日后的能量"},
    {title: "传递善意", desc: "用一个小善举把这份温暖延续下去"}
  ],
  平静: [
    {title: "静心冥想", desc: "闭眼专注呼吸 5 分钟，巩固内心的清朗"},
    {title: "户外漫步", desc: "出去走走，感受空气与光影的自然节奏"},
    {title: "阅读放松", desc: "读几页喜欢的书，享受不被打扰的时光"}
  ],
  思考: [
    {title: "梳理清单", desc: "把脑中盘旋的想法写下来，化繁为简"},
    {title: "散步思考", desc: "边走边想，让紧绷的思绪在放松中舒展"},
    {title: "设定时限", desc: "给思考设个 15 分钟闹钟，避免过度内耗"}
  ],
  惊讶: [
    {title: "接纳变化", desc: "先停顿几秒深呼吸，平静看待意料之外的事"},
    {title: "记录新奇", desc: "写下让你意外的发现，保持对生活的好奇"},
    {title: "多维视角", desc: "换个角度看看这件事带来的新可能"}
  ],
  难过: [
    {title: "允许释放", desc: "不必强撑，可以倾诉或安静待一会儿释放情绪"},
    {title: "自我关怀", desc: "喝杯热饮、洗个热水澡，先照顾好身体"},
    {title: "舒缓音乐", desc: "听几首温和治愈的曲子，让情绪慢慢平复"}
  ],
  生气: [
    {title: "4-6 深呼吸", desc: "先离开现场，吸气 4 秒、呼气 6 秒重复 8 次"},
    {title: "延迟回应", desc: "给自己 10 分钟冷静缓冲期，再做沟通决定"},
    {title: "身体泄压", desc: "快走几分钟或冷水洗脸，释放紧绷的肾上腺素"}
  ],
  疲惫: [
    {title: "闭目小憩", desc: "放下屏幕闭眼 15 分钟，给大脑短暂重启"},
    {title: "肩颈伸展", desc: "活动肩颈和腰背，缓解久坐或紧绷带来的劳累"},
    {title: "降低标准", desc: "今天只做最必要的 1 件事，其余安心留给明天"}
  ],
  焦虑: [
    {title: "4-7-8 呼吸法", desc: "吸气 4 秒、屏息 7 秒、呼气 8 秒，快速稳住心率"},
    {title: "5-4-3 接地", desc: "说出眼前 5 个物体、4 种声音、3 种触感，回到当下"},
    {title: "拆分小步", desc: "把担心的事拆成 5 分钟能做完的第一小步"}
  ],
  孤独: [
    {title: "主动联系", desc: "给信任的朋友或家人发条问候，哪怕只是闲聊"},
    {title: "温柔独处", desc: "泡杯热茶、看部暖心影片，把独处变成充电"},
    {title: "走出房间", desc: "去公园、书店或咖啡馆感受周围温和的人气"}
  ],
  压力: [
    {title: "任务分级", desc: "挑出最紧急的 1 项先推进，其它暂放一旁"},
    {title: "呼吸引导", desc: "使用 SparkBox 呼吸引导放松 3 分钟，卸下紧绷"},
    {title: "寻求分担", desc: "和同事、朋友或家人沟通，别把所有事独自扛"}
  ]
}

const COMMON_RELIEF = [
  {title: "深呼吸放松", desc: "缓慢腹式呼吸 5 次，让心率与思绪平复下来"},
  {title: "户外散步", desc: "出门走动 10 分钟，呼吸新鲜空气转换视角"},
  {title: "充足睡眠", desc: "保证规律作息，让身心在睡眠中自然修复"},
  {title: "轻柔伸展", desc: "放松双肩与脖颈，缓解身体隐性紧张"}
]

function pad2(n) {
  return n < 10 ? "0" + n : "" + n
}

export function formatMoodTime(ms) {
  const d = new Date(Number(ms) || Date.now())
  return (
    d.getFullYear() +
    "-" +
    pad2(d.getMonth() + 1) +
    "-" +
    pad2(d.getDate()) +
    " " +
    pad2(d.getHours()) +
    ":" +
    pad2(d.getMinutes())
  )
}

export function formatMoodShortTime(timeStr) {
  const s = String(timeStr || "").trim()
  if (s.length >= 16 && s.charAt(4) === "-") return s.slice(5, 16)
  return s || ""
}

export function splitMoodTokens(val, maxLen, maxChars) {
  const cap = maxLen || 8
  const charCap = maxChars || 24
  const raw = Array.isArray(val)
    ? val
    : String(val || "")
        .split(/[、,，;；|\n]+/)
  const out = []
  for (let i = 0; i < raw.length && out.length < cap; i++) {
    const s = String(raw[i] || "").trim().slice(0, charCap)
    if (s && out.indexOf(s) < 0) out.push(s)
  }
  return out
}

export function normalizeMoodRecord(raw, nowMs) {
  const now = Number(nowMs) || Date.now()
  if (!raw || typeof raw !== "object") return null
  const types = splitMoodTokens(Array.isArray(raw.types) && raw.types.length ? raw.types : raw.type || raw.moods, 6, 16)
  if (!types.length) return null
  const texts = splitMoodTokens(Array.isArray(raw.texts) && raw.texts.length ? raw.texts : raw.text || raw.desc, 6, 36)
  const ts = Number(raw.ts) || now
  const time = String(raw.time || "").trim() || formatMoodTime(ts)
  const recordType = raw.recordType === "daily" ? "daily" : "current"
  return {
    id: String(raw.id || "m_" + ts + "_" + Math.floor(Math.random() * 99)),
    recordType,
    types,
    type: types.join("、"),
    texts,
    text: texts.join("、"),
    time,
    ts
  }
}

export function getMoodPolarity(mood) {
  const types = mood ? (Array.isArray(mood.types) && mood.types.length ? mood.types : splitMoodTokens(mood.type, 6)) : []
  let pos = 0
  let neg = 0
  for (let i = 0; i < types.length; i++) {
    const m = MOOD_MAP[types[i]]
    if (!m) continue
    if (m.group === "pos") pos++
    else if (m.group === "neg") neg++
  }
  if (neg > pos) return "neg"
  if (pos > 0 && neg === 0) return "pos"
  if (pos > neg) return "pos"
  return "neu"
}

export function scoreSingleMood(mood) {
  if (!mood || typeof mood !== "object") return 50
  const types = Array.isArray(mood.types) && mood.types.length ? mood.types : splitMoodTokens(mood.type, 6)
  let base = 50
  let posCnt = 0
  let negCnt = 0
  let sum = 0
  let valid = 0
  for (let i = 0; i < types.length; i++) {
    const m = MOOD_MAP[types[i]]
    if (m) {
      sum += m.score
      valid++
      if (m.group === "pos") posCnt++
      else if (m.group === "neg") negCnt++
    }
  }
  if (valid > 0) {
    base = sum / valid
    if (posCnt > 0 && negCnt > 0) {
      const ratio = negCnt / (posCnt + negCnt)
      base = base * (1 - ratio * 0.3)
    }
  }
  const texts = Array.isArray(mood.texts) && mood.texts.length ? mood.texts : splitMoodTokens(mood.text, 6)
  let tSum = 0
  let tCnt = 0
  for (let i = 0; i < texts.length; i++) {
    if (TEXT_SCORE_MAP[texts[i]] !== undefined) {
      tSum += TEXT_SCORE_MAP[texts[i]]
      tCnt++
    }
  }
  if (tCnt > 0) {
    base = base * 0.7 + (tSum / tCnt) * 0.3
  }
  return Math.max(0, Math.min(100, Math.round(base)))
}

function collectTopItems(records) {
  const typeCounts = Object.create(null)
  const textCounts = Object.create(null)
  for (let i = 0; i < records.length; i++) {
    const r = records[i]
    if (!r) continue
    const ts = Array.isArray(r.types) && r.types.length ? r.types : splitMoodTokens(r.type, 6)
    for (let j = 0; j < ts.length; j++) typeCounts[ts[j]] = (typeCounts[ts[j]] || 0) + 1
    const xs = Array.isArray(r.texts) && r.texts.length ? r.texts : splitMoodTokens(r.text, 6)
    for (let j = 0; j < xs.length; j++) textCounts[xs[j]] = (textCounts[xs[j]] || 0) + 1
  }
  const topTypes = Object.keys(typeCounts)
    .sort((a, b) => typeCounts[b] - typeCounts[a])
    .slice(0, 3)
  const topTexts = Object.keys(textCounts)
    .sort((a, b) => textCounts[b] - textCounts[a])
    .slice(0, 3)
  return {topTypes, topTexts}
}

export function evaluateMoodState(records) {
  const list = Array.isArray(records) ? records.filter(Boolean) : []
  if (list.length === 0) {
    return {
      score: 0,
      count: 0,
      level: "empty",
      color: "#6b7280",
      title: "暂无评分",
      message: "记录你的第一条心情，开启静心轨迹",
      range: "0-100分",
      suggestion: "点击下方按钮记录此刻心情",
      topTypes: [],
      topTexts: [],
      stabilityBonus: 0
    }
  }

  const scores = []
  let wSum = 0
  let wTotal = 0
  for (let i = 0; i < list.length; i++) {
    const sc = scoreSingleMood(list[i])
    scores.push(sc)
    const w = list.length - i
    wSum += sc * w
    wTotal += w
  }
  const weightedAvg = wTotal > 0 ? wSum / wTotal : 50

  let stabilityBonus = 0
  if (scores.length >= 3) {
    const recent = scores.slice(0, 5)
    let rSum = 0
    for (let i = 0; i < recent.length; i++) rSum += recent[i]
    const avg = rSum / recent.length
    let vSum = 0
    for (let i = 0; i < recent.length; i++) vSum += Math.pow(recent[i] - avg, 2)
    const sd = Math.sqrt(vSum / recent.length)
    if (sd < 10) stabilityBonus = 5
    else if (sd < 20) stabilityBonus = 3
    else if (sd < 30) stabilityBonus = 1
  }

  const finalScore = Math.max(0, Math.min(100, Math.round(weightedAvg + stabilityBonus)))
  const tops = collectTopItems(list)

  let level = "warn"
  let color = "#f87171"
  let title = "需要注意"
  let message = "近期负面情绪偏多，记得好好休息或倾诉"
  let range = "0-39分"
  let suggestion = "建议充分休息，必要时向亲友或专业人士倾诉"

  if (finalScore >= 85) {
    level = "great"
    color = "#34d399"
    title = "非常好"
    message = "近期精神状态非常饱满，继续保持这份好心情"
    range = "85-100分"
    suggestion = "保持当前节奏，适度运动与分享快乐"
  } else if (finalScore >= 70) {
    level = "good"
    color = "#34d399"
    title = "良好"
    message = "整体情绪稳定向好，继续保持规律生活"
    range = "70-84分"
    suggestion = "继续维持良好心态与作息习惯"
  } else if (finalScore >= 55) {
    level = "mid"
    color = "#fbbf24"
    title = "一般"
    message = "情绪略有起伏，注意劳逸结合适时放松"
    range = "55-69分"
    suggestion = "适当休息调整作息，做些轻松的小事"
  } else if (finalScore >= 40) {
    level = "low"
    color = "#fb923c"
    title = "偏低"
    message = "近期状态有些疲倦低落，放慢节奏照顾自己"
    range = "40-54分"
    suggestion = "建议散步、听舒缓音乐或做 3 分钟呼吸引导"
  }

  return {
    score: finalScore,
    count: list.length,
    level,
    color,
    title,
    message,
    range,
    suggestion,
    topTypes: tops.topTypes,
    topTexts: tops.topTexts,
    stabilityBonus
  }
}

export function generateReliefMethods(records) {
  const list = Array.isArray(records) ? records.filter(Boolean) : []
  const {topTypes} = collectTopItems(list)
  const out = []
  const seen = Object.create(null)
  const pushOne = (item) => {
    if (!item || seen[item.title] || out.length >= 6) return
    seen[item.title] = 1
    out.push(item)
  }
  for (let i = 0; i < topTypes.length; i++) {
    const arr = Object.prototype.hasOwnProperty.call(RELIEF_BY_MOOD, topTypes[i]) ? RELIEF_BY_MOOD[topTypes[i]] : null
    if (!arr) continue
    for (let j = 0; j < arr.length && j < 2; j++) pushOne(arr[j])
  }
  for (let i = 0; i < COMMON_RELIEF.length && out.length < 4; i++) {
    pushOne(COMMON_RELIEF[i])
  }
  return out
}

export function generateCauseAnalysis(records, scoreVal) {
  const list = Array.isArray(records) ? records.filter(Boolean) : []
  if (!list.length) {
    return [{title: "暂无数据", desc: "记录几次心情后，系统将为你生成个性化情绪分析"}]
  }
  const st = scoreVal !== undefined ? {score: Number(scoreVal) || 0, ...collectTopItems(list)} : evaluateMoodState(list)
  const mainTypes = st.topTypes || []
  const mainTexts = st.topTexts || []
  const posTypes = mainTypes.filter((t) => MOOD_MAP[t] && MOOD_MAP[t].group === "pos")
  const negTypes = mainTypes.filter((t) => MOOD_MAP[t] && MOOD_MAP[t].group === "neg")
  const out = []

  if (st.score >= 85) {
    if (posTypes.length) out.push({title: "积极心态", desc: `近期高频情绪为「${mainTypes.join("、")}」，状态很健康`})
    out.push({title: "情绪优势", desc: "你能够较好地感知并维持愉悦与平稳"})
    out.push({title: "维持建议", desc: "保持规律睡眠与适度社交，延续这份好状态"})
  } else if (st.score >= 70) {
    if (mainTypes.length) out.push({title: "主要情绪", desc: `近期以「${mainTypes.join("、")}」为主，整体比较稳定`})
    if (negTypes.length) out.push({title: "注意平衡", desc: `偶尔出现「${negTypes.join("、")}」，留意及时放松调节`})
    out.push({title: "维持建议", desc: "延续好习惯，累了就给自己留一点空白时间"})
  } else if (st.score >= 55) {
    if (posTypes.length && negTypes.length) {
      out.push({title: "情绪波动", desc: `同时出现「${mainTypes.join("、")}」，近期起伏稍明显`})
    } else if (negTypes.length) {
      out.push({title: "负面情绪", desc: `近期「${negTypes.join("、")}」出现较多，需留意节奏`})
    }
    if (mainTexts.length) out.push({title: "自我感知", desc: `你常记录到「${mainTexts.join("、")}」`})
    out.push({title: "调整方向", desc: "适当减少信息过载，多休息并安排轻度运动"})
  } else if (st.score >= 40) {
    if (negTypes.length) out.push({title: "主要压力源", desc: `「${negTypes.join("、")}」占比较多，需要特别关照自己`})
    if (mainTexts.length) out.push({title: "自我感知", desc: `你频繁感到「${mainTexts.join("、")}」`})
    out.push({title: "改善方向", desc: "增加休息与睡眠，拆分待办任务，降低不必要负担"})
  } else {
    if (negTypes.length) out.push({title: "情绪警示", desc: `「${negTypes.join("、")}」持续偏高，建议立即停下来缓一缓`})
    if (mainTexts.length) out.push({title: "自我感知", desc: `近期持续感受到「${mainTexts.join("、")}」`})
    out.push({title: "暖心提醒", desc: "你的情绪健康很重要，不要独自硬扛，多向信任的人或专业机构求助"})
  }
  return out
}

export function buildRecentMoodReport(records, daysCount, nowMs) {
  const nDays = Math.max(1, Math.min(7, Number(daysCount) || 3))
  const list = Array.isArray(records) ? records.filter(Boolean) : []
  const base = new Date(Number(nowMs) || Date.now())
  const days = []
  const byDate = Object.create(null)

  for (let i = 0; i < nDays; i++) {
    const d = new Date(base.getFullYear(), base.getMonth(), base.getDate() - i)
    const y = d.getFullYear()
    const m = pad2(d.getMonth() + 1)
    const dd = pad2(d.getDate())
    const fullDate = `${y}-${m}-${dd}`
    const item = {
      fullDate,
      monthNum: d.getMonth() + 1,
      dayNum: d.getDate(),
      displayDate: `${m}月${dd}日 ${WEEKDAYS[d.getDay()]}`,
      shortDate: `${m}/${dd}`,
      records: [],
      count: 0,
      avgScore: 0
    }
    days.push(item)
    byDate[fullDate] = item
  }

  for (let i = 0; i < list.length; i++) {
    const r = list[i]
    const parts = String(r.time || "").trim().split(" ")
    const dayObj = byDate[parts[0]]
    if (dayObj) {
      dayObj.records.push({
        id: r.id,
        time: parts[1] || "00:00",
        recordType: r.recordType === "daily" ? "daily" : "current",
        type: r.type || (Array.isArray(r.types) ? r.types.join("、") : ""),
        types: Array.isArray(r.types) ? r.types : splitMoodTokens(r.type, 6),
        text: r.text || "",
        score: scoreSingleMood(r),
        polarity: getMoodPolarity(r)
      })
    }
  }

  let totalRecords = 0
  for (let i = 0; i < days.length; i++) {
    const day = days[i]
    day.records.sort((a, b) => String(b.time).localeCompare(String(a.time)))
    day.count = day.records.length
    totalRecords += day.count
    if (day.count > 0) {
      let s = 0
      for (let j = 0; j < day.count; j++) s += day.records[j].score
      day.avgScore = Math.round(s / day.count)
    }
  }

  const startDisp = days[days.length - 1].displayDate
  const endDisp = days[0].displayDate
  return {
    dateRangeText: `${startDisp} 至 ${endDisp}`,
    totalRecords,
    days
  }
}

function utf8Len(str) {
  let bytes = 0
  for (let i = 0; i < str.length; i++) {
    const c = str.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

export function buildDetailedExportText(report, maxBytes) {
  if (!report || !Array.isArray(report.days)) return "近3天情绪报告\n暂无记录"
  const budget = Math.max(180, Number(maxBytes) || 460)
  const lines = [
    `近${report.days.length}天情绪报告`,
    `时间范围: ${report.dateRangeText}`,
    "========================"
  ]
  const footer = "\n========================\nSparkBox 静心轨迹生成"
  const truncLine = "...(更多请用精简码导出)"
  let curBytes = utf8Len(lines.join("\n")) + utf8Len(footer) + utf8Len("\n" + truncLine)
  let truncated = false
  for (let i = 0; i < report.days.length && !truncated; i++) {
    const day = report.days[i]
    const head = `\n${day.displayDate}`
    if (curBytes + utf8Len(head) > budget) {
      truncated = true
      break
    }
    lines.push("")
    lines.push(day.displayDate)
    curBytes += utf8Len(head) + 1
    if (day.records.length > 0) {
      for (let j = 0; j < day.records.length; j++) {
        const r = day.records[j]
        const row = `  ${r.time}: ${r.type}${r.text ? " - " + r.text : ""}`
        if (curBytes + utf8Len(row) + 1 > budget) {
          truncated = true
          break
        }
        lines.push(row)
        curBytes += utf8Len(row) + 1
      }
    } else {
      const noneRow = "  当天没有记录"
      if (curBytes + utf8Len(noneRow) + 1 > budget) {
        truncated = true
        break
      }
      lines.push(noneRow)
      curBytes += utf8Len(noneRow) + 1
    }
  }
  if (truncated) lines.push(truncLine)
  lines.push("")
  lines.push("========================")
  lines.push("SparkBox 静心轨迹生成")
  return lines.join("\n")
}

export function buildCompactExportCode(report) {
  if (!report || !Array.isArray(report.days)) return "M0"
  let encoded = "M" + report.days.length
  for (let i = 0; i < report.days.length; i++) {
    const day = report.days[i]
    const dateCode = `${day.monthNum}*${day.dayNum}`
    const codes = []
    for (let j = 0; j < day.records.length; j++) {
      const types = day.records[j].types || splitMoodTokens(day.records[j].type, 6)
      for (let k = 0; k < types.length; k++) {
        const m = MOOD_MAP[types[k]]
        if (m && codes.indexOf(m.code) < 0) codes.push(m.code)
      }
    }
    encoded += `;${dateCode}:${codes.length ? codes.join(",") : "0"}`
  }
  return encoded
}
