// Pure Tool Search Engine: Pinyin initials, aliases, multi-token matching & relevance ranking

export const TOOL_ALIASES = {
  // 1. 资讯与查询
  vocab: "cd bc danci yingyu cidian word",
  quote: "mryy jinju shici yulu",
  knowledge: "mrxz lengzhishi kepu",
  history: "szjr lishi",
  calendar: "wnl nl rili nongli jieqi",
  waste: "ljfl laji fenlei",
  kinship: "qqch qinqi chenghu",
  timezone: "sqhs shiqu shijie",
  food: "jrys chisha chi fan wancan",
  horoscope: "xzys xingzuo yunshi",
  livefeed: "sszx tq tianqi xinwen gushi weather news",
  reference: "ysjj yuansu zhouqibiao jijiu",

  // 2. 日程与记录
  bodybattery: "stdl shenti dianliang jiankang",
  mood: "jxgj xinqing qingxu riji",
  notes: "bjb bq biji bianqian memo",
  reader: "gcyd gcb geci yuedu lrc",
  ebook: "dzs xiaoshuo shuji txt epub book",
  passbox: "pj qjm qujianma kuaidi gaotie hangban piao",
  todo: "dbqd daiban qingdan gouwu task",
  hiit: "jx djs daojishi xunlian tabata",
  habits: "rcdk daka xiguan",
  targets: "mb jnr jinianri daoshuri",
  timeleft: "sysj shengyu shijian",
  timetable: "kb kcb kechengbiao shangke kebiao",
  scoreboard: "jfp jifen bisai",
  counter: "dxjsq jishu",
  pomodoro: "fqz fanqie zhuanzhu",
  water: "ysjl heshui yinshui",
  breathe: "hxyd huxi zhumian",

  // 3. 实用与系统
  aichat: "ai chat gpt llm duihua zhushou",
  map: "dt wsdt ditu daohang luxian gps gpx nav",
  calc: "jsq kxjsq jisuanqi suanshu",
  unit: "dwhs danwei huansuan",
  fx: "hlhs huilv huobi",
  fitcalc: "syss bmi peisu aa jinzhi",
  caffeine: "kfy kafei kafeiyin",
  datecalc: "rqjs riqi tianshu",
  password: "mmsc mima pwd",
  morse: "msmm mosi",
  totp: "dtkl kouling 2fa yanzhengma",
  qrcode: "kjsm ewm erweima tiaoxingma qr",
  flashlight: "sdt shoudian hongguang sos light",
  palette: "kjsk seka buguang",
  deskclock: "zmbn shizhong chuangtou clock",
  displaytest: "xscs pingmu huaidian",
  ruler: "dzcz chizi zhichi",
  level: "spy lp shuipingyi luopan qiya compass",
  remote: "sjfy fanye yaokong ppt",
  sysinfo: "xtxx xitong xinxi dianliang",
  storage: "cckj cunchu qingli huancun",
  benchmark: "xncs paofen",

  // 4. 趣味与媒体
  album: "xc xiangce zhaopian tupian photo",
  pight: "tfk tuifangkuai jiemi",
  glowstick: "yyygb yingguangbang",
  marquee: "pmd dm paomadeng danmu",
  vibrator: "zdsys zhendong",
  cube: "mfjs mofang wca",
  metronome: "jpq jiepaiqi bpm",
  cps: "sscs shousu liandian",
  reaction: "fycy fanying",
  muyu: "sbmy muyu gongde",
  answers: "dazs daanzhishu",
  random: "sjzx shaizi yingbi suiji",
  motion: "tgyx tigan",
  riddles: "njjzw naojin miti",
  pixel: "xshb xiangsu huaban",
  schulte: "setfg shuerte",
  game2048: "2048 hecheng",
  mines: "wssl saolei",
  snake: "tcs tanchishe",
  memory: "jyfp fanpai",
  tictactoe: "jzq jingziqi",
  sudoku: "mnsd shudu"
}

export const HOT_KEYWORDS = {
  all: ["地图", "课表", "电子书", "相册", "取件码", "计算器", "AI", "天气"],
  info: ["词典", "万年历", "天气", "垃圾", "时区", "元素"],
  schedule: ["课表", "电子书", "取件码", "笔记本", "待办", "番茄"],
  utility: ["地图", "AI", "计算器", "口令", "手电", "存储"],
  fun: ["相册", "推方块", "木鱼", "2048", "扫雷", "弹幕"]
}

export function getHotKeywords(categoryId) {
  return HOT_KEYWORDS[categoryId] || HOT_KEYWORDS.all
}

export function normalizeQuery(raw) {
  return String(raw || "")
    .replace(/\s+/g, " ")
    .trim()
    .slice(0, 60)
}

function scoreToken(tok, nameLow, idLow, aliasList, descLow, catLow) {
  if (!tok) return 0
  if (nameLow === tok || idLow === tok) return 100
  if (nameLow.indexOf(tok) === 0) return 80
  if (nameLow.indexOf(tok) >= 0) return 60
  for (let i = 0; i < aliasList.length; i++) {
    const a = aliasList[i]
    if (a === tok) return 55
    if (a.indexOf(tok) === 0) return 45
  }
  if (idLow.indexOf(tok) === 0) return 42
  if (idLow.indexOf(tok) >= 0) return 35
  for (let i = 0; i < aliasList.length; i++) {
    if (aliasList[i].indexOf(tok) >= 0) return 30
  }
  if (descLow.indexOf(tok) >= 0) return 20
  if (catLow.indexOf(tok) >= 0) return 10
  return 0
}

export function searchTools(tools, categories, opts) {
  const o = opts || {}
  const qNorm = normalizeQuery(o.query).toLowerCase()
  if (!qNorm) return []
  const tokens = qNorm.split(" ").filter(Boolean)
  if (!tokens.length) return []

  const hidden = Array.isArray(o.hiddenTools) ? o.hiddenTools : []
  const catId = String(o.categoryId || "")
  const catMap = {}
  const cats = Array.isArray(categories) ? categories : []
  for (let i = 0; i < cats.length; i++) {
    if (cats[i] && cats[i].id) catMap[cats[i].id] = cats[i]
  }

  const hits = []
  const src = Array.isArray(tools) ? tools : []
  for (let i = 0; i < src.length; i++) {
    const tool = src[i]
    if (!tool || hidden.indexOf(tool.id) >= 0) continue
    if (catId && tool.category !== catId) continue

    const cat = catMap[tool.category]
    const nameLow = String(tool.name || "").toLowerCase()
    const idLow = String(tool.id || "").toLowerCase()
    const descLow = String(tool.desc || "").toLowerCase()
    const catLow = cat ? (String(cat.name || "") + " " + String(cat.shortName || "")).toLowerCase() : ""
    const aliasStr = TOOL_ALIASES[tool.id] || ""
    const aliasList = aliasStr ? aliasStr.split(" ") : []

    let totalScore = 0
    let matchedAll = true
    for (let t = 0; t < tokens.length; t++) {
      const s = scoreToken(tokens[t], nameLow, idLow, aliasList, descLow, catLow)
      if (s <= 0) {
        matchedAll = false
        break
      }
      totalScore += s
    }
    if (!matchedAll) continue

    // Bonus for full phrase match in name
    if (tokens.length > 1 && nameLow.indexOf(qNorm) >= 0) totalScore += 25
    hits.push({
      id: tool.id,
      name: tool.name,
      desc: tool.desc,
      icon: tool.icon,
      catShort: cat ? cat.shortName : "",
      score: totalScore,
      order: i
    })
  }

  hits.sort((a, b) => (b.score !== a.score ? b.score - a.score : a.order - b.order))
  return hits
}

export function pushSearchHistory(list, query, maxLen) {
  const q = normalizeQuery(query)
  const cap = Number(maxLen) > 0 ? Number(maxLen) : 6
  const cur = Array.isArray(list) ? list : []
  if (!q) return cur.slice(0, cap)
  const qLow = q.toLowerCase()
  const out = [q]
  for (let i = 0; i < cur.length && out.length < cap; i++) {
    const item = normalizeQuery(cur[i])
    if (item && item.toLowerCase() !== qLow) out.push(item)
  }
  return out
}
