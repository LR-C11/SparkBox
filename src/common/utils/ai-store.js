import fetch from "@system.fetch"
import {getJson, setJson} from "./storage"

export const MAX_AI_PROVIDERS = 5

export const DEFAULT_AI_CONFIG = {
  connMode: "plugin", // "plugin" | "fetch"
  activeId: "",
  providers: [],
  systemPrompt: "你是小米穿戴设备上的 SparkBox AI 助手，请用简洁清晰的中文回答，避免冗长排版。",
  memoryEnabled: true,
  autoMemory: true,
  webSearch: true,
  kbType: "QWERTY"
}

export function normalizeAiConfig(raw) {
  const base = Object.assign({}, DEFAULT_AI_CONFIG)
  if (!raw || typeof raw !== "object") return base
  base.connMode = raw.connMode === "fetch" ? "fetch" : "plugin"
  base.memoryEnabled = raw.memoryEnabled !== false
  base.autoMemory = raw.autoMemory !== false
  base.webSearch = raw.webSearch !== false
  base.kbType = raw.kbType === "T9" ? "T9" : "QWERTY"
  if (typeof raw.systemPrompt === "string" && raw.systemPrompt.trim()) {
    base.systemPrompt = raw.systemPrompt.trim().slice(0, 320)
  }
  const list = Array.isArray(raw.providers) ? raw.providers : []
  const clean = []
  for (let i = 0; i < list.length && clean.length < MAX_AI_PROVIDERS; i++) {
    const p = list[i]
    if (!p || typeof p !== "object") continue
    const baseUrl = String(p.baseUrl || p.url || "").trim()
    const model = String(p.model || "").trim()
    const apiKey = String(p.apiKey || p.key || "").trim()
    if (!baseUrl && !model && !apiKey) continue
    clean.push({
      id: String(p.id || "p_" + (i + 1)),
      name: String(p.name || model || "自定义接口").trim().slice(0, 24),
      baseUrl: baseUrl.slice(0, 180),
      apiKey: apiKey.slice(0, 220),
      model: (model || "gpt-4o-mini").slice(0, 64)
    })
  }
  base.providers = clean
  const aid = String(raw.activeId || "")
  if (aid && clean.some((x) => x.id === aid)) base.activeId = aid
  else base.activeId = clean.length ? clean[0].id : ""
  return base
}

export function getActiveProvider(cfg) {
  if (!cfg || !Array.isArray(cfg.providers) || !cfg.providers.length) return null
  for (let i = 0; i < cfg.providers.length; i++) {
    if (cfg.providers[i].id === cfg.activeId) return cfg.providers[i]
  }
  return cfg.providers[0]
}

export function maskApiKey(key) {
  const s = String(key || "").trim()
  if (!s) return "未配置"
  if (s.length <= 8) return "****"
  return s.slice(0, 4) + "****" + s.slice(-4)
}

export function loadAiConfig(cb) {
  getJson("ai_config", null, (raw) => {
    if (typeof cb === "function") cb(normalizeAiConfig(raw))
  })
}

export function saveAiConfig(patch, cb) {
  loadAiConfig((cur) => {
    const merged = normalizeAiConfig(Object.assign({}, cur, patch || {}))
    setJson("ai_config", merged, (ok) => {
      if (typeof cb === "function") cb(ok, merged)
    })
  })
}

export function mergeSyncedAiConfig(incoming, cb) {
  loadAiConfig((cur) => {
    const inc = incoming && typeof incoming === "object" ? incoming : {}
    const mode = inc.mode === "replace" ? "replace" : "merge"
    let providers = cur.providers
    if (Array.isArray(inc.providers)) {
      if (mode === "replace") {
        providers = inc.providers.slice(0, MAX_AI_PROVIDERS)
      } else {
        const merged = []
        const pushProv = (p) => {
          if (!p || typeof p !== "object" || merged.length >= MAX_AI_PROVIDERS) return
          const u = String(p.baseUrl || p.url || "").trim().toLowerCase()
          const m = String(p.model || "").trim().toLowerCase()
          const id = String(p.id || "")
          if (!u && !m) return
          for (let i = 0; i < merged.length; i++) {
            const eu = String(merged[i].baseUrl || "").trim().toLowerCase()
            const em = String(merged[i].model || "").trim().toLowerCase()
            if ((id && merged[i].id === id) || (u && m && eu === u && em === m)) return
          }
          merged.push(p)
        }
        for (let i = 0; i < inc.providers.length; i++) pushProv(inc.providers[i])
        for (let i = 0; i < cur.providers.length; i++) pushProv(cur.providers[i])
        providers = merged
      }
    }
    const next = normalizeAiConfig({
      connMode: inc.connMode || cur.connMode || "plugin",
      kbType: cur.kbType || "QWERTY",
      memoryEnabled: cur.memoryEnabled !== false,
      autoMemory: inc.autoMemory !== undefined ? inc.autoMemory !== false : cur.autoMemory !== false,
      webSearch: inc.webSearch !== undefined ? inc.webSearch !== false : cur.webSearch !== false,
      activeId: inc.activeId || cur.activeId,
      providers,
      systemPrompt: inc.systemPrompt || cur.systemPrompt
    })
    setJson("ai_config", next, (ok) => {
      if (typeof cb === "function") cb(ok, next)
    })
  })
}

export const MAX_AI_SKILLS = 5

export function normalizeAiSkills(raw) {
  const src = raw && typeof raw === "object" ? raw : {}
  const list = Array.isArray(raw) ? raw : Array.isArray(src.items) ? src.items : Array.isArray(src.skills) ? src.skills : []
  const items = []
  const seenIds = {}
  for (let i = 0; i < list.length && items.length < MAX_AI_SKILLS; i++) {
    const s = list[i]
    if (!s || typeof s !== "object") continue
    const prompt = String(s.prompt || s.content || "").trim().slice(0, 900)
    if (!prompt) continue
    const id = String(s.id || "sk_" + (i + 1)).slice(0, 28)
    if (seenIds[id]) continue
    seenIds[id] = true
    const name = String(s.name || s.title || "Skill " + (i + 1)).trim().slice(0, 20)
    const desc = String(s.desc || s.description || name).trim().slice(0, 48)
    const cat = s.cat === "persona" ? "persona" : "skill"
    items.push({id, name, desc, cat, prompt})
  }
  const rawAct = Array.isArray(src.activeIds) ? src.activeIds : src.activeId ? [src.activeId] : []
  const activeIds = []
  for (let i = 0; i < rawAct.length && activeIds.length < MAX_AI_SKILLS; i++) {
    const id = String(rawAct[i] || "")
    if (id && seenIds[id] && activeIds.indexOf(id) < 0) activeIds.push(id)
  }
  return {activeId: activeIds[0] || "", activeIds, items, updatedAt: Number(src.updatedAt) || Date.now()}
}

export function loadAiSkills(cb) {
  getJson("ai_skills", null, (raw) => {
    if (typeof cb === "function") cb(normalizeAiSkills(raw))
  })
}

export function saveAiSkills(store, cb) {
  const norm = normalizeAiSkills(store)
  setJson("ai_skills", norm, (ok) => {
    if (typeof cb === "function") cb(!!ok, norm)
  })
}

export function mergeSyncedAiSkills(incoming, cb) {
  const incNorm = normalizeAiSkills(incoming)
  const mode = incoming && typeof incoming === "object" && incoming.mode === "replace" ? "replace" : "merge"
  if (mode === "replace" || incNorm.items.length === 0) {
    setJson("ai_skills", incNorm, (ok) => {
      if (typeof cb === "function") cb(!!ok, incNorm)
    })
    return
  }
  loadAiSkills((cur) => {
    const mergedItems = []
    const pushUnique = (sk) => {
      if (!sk || !sk.prompt || mergedItems.length >= MAX_AI_SKILLS) return
      for (let i = 0; i < mergedItems.length; i++) {
        if (mergedItems[i].id === sk.id || mergedItems[i].name === sk.name) return
      }
      mergedItems.push(sk)
    }
    for (let i = 0; i < incNorm.items.length; i++) pushUnique(incNorm.items[i])
    for (let i = 0; i < cur.items.length; i++) pushUnique(cur.items[i])
    const activeIds = []
    const addAct = (id) => {
      if (id && activeIds.length < MAX_AI_SKILLS && activeIds.indexOf(id) < 0 && mergedItems.some((x) => x.id === id)) {
        activeIds.push(id)
      }
    }
    for (let i = 0; i < incNorm.activeIds.length; i++) addAct(incNorm.activeIds[i])
    for (let i = 0; i < cur.activeIds.length; i++) addAct(cur.activeIds[i])
    const next = normalizeAiSkills({activeIds, items: mergedItems, updatedAt: Date.now()})
    setJson("ai_skills", next, (ok) => {
      if (typeof cb === "function") cb(!!ok, next)
    })
  })
}

export function getActiveSkills(skillStore) {
  if (!skillStore || !Array.isArray(skillStore.items)) return []
  const ids = Array.isArray(skillStore.activeIds)
    ? skillStore.activeIds
    : skillStore.activeId
      ? [skillStore.activeId]
      : []
  if (!ids.length) return []
  const out = []
  for (let i = 0; i < ids.length && out.length < MAX_AI_SKILLS; i++) {
    for (let j = 0; j < skillStore.items.length; j++) {
      if (skillStore.items[j].id === ids[i]) {
        out.push(skillStore.items[j])
        break
      }
    }
  }
  return out
}

export function getActiveSkill(skillStore) {
  const list = getActiveSkills(skillStore)
  return list.length ? list[0] : null
}

export function composeSystemPrompt(cfg, activeSkillsOrOne, memoryList) {
  let sys = (cfg && cfg.systemPrompt) || DEFAULT_AI_CONFIG.systemPrompt
  const list = Array.isArray(activeSkillsOrOne)
    ? activeSkillsOrOne.filter((s) => s && s.prompt)
    : activeSkillsOrOne && activeSkillsOrOne.prompt
      ? [activeSkillsOrOne]
      : []
  if (list.length === 1) {
    sys = `【当前激活技能/人格：${list[0].name}】\n${list[0].prompt}\n\n（请保持简洁清晰，适配手表屏幕阅读）`
  } else if (list.length > 1) {
    const perCap = Math.max(220, Math.floor(1250 / list.length))
    const parts = [`【当前同时激活 ${list.length} 个技能/人格】`]
    for (let i = 0; i < list.length; i++) {
      parts.push(`${i + 1}. [${list[i].name}]：${String(list[i].prompt).slice(0, perCap)}`)
    }
    parts.push("（请综合以上激活的技能与人格，保持简洁清晰，适配手表屏幕阅读）")
    sys = parts.join("\n")
  }
  if ((!cfg || cfg.memoryEnabled !== false) && Array.isArray(memoryList) && memoryList.length > 0) {
    sys += "\n已记住的用户信息：" + memoryList.join("；")
  }
  return sys
}

export function loadAiSessions(cb) {
  getJson("ai_sessions", [], (raw) => {
    const arr = Array.isArray(raw) ? raw : []
    if (typeof cb === "function") cb(arr)
  })
}

export function saveAiSessions(list, cb) {
  const safe = Array.isArray(list) ? list.slice(0, 10) : []
  setJson("ai_sessions", safe, (ok) => {
    if (typeof cb === "function") cb(ok)
  })
}

const MAX_AI_MEMORIES = 24
const UNIQUE_MEM_PREFIXES = ["用户名字：", "年龄：", "生日：", "所在城市：", "身份："]

export function normalizeMemoryList(raw) {
  const src = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : []
  const out = []
  const seen = {}
  for (let i = 0; i < src.length && out.length < MAX_AI_MEMORIES; i++) {
    const s = String(typeof src[i] === "string" ? src[i] : (src[i] && (src[i].text || src[i].content)) || "")
      .replace(/[\r\n]+/g, " ")
      .trim()
      .slice(0, 60)
    if (s.length < 2) continue
    const key = s.toLowerCase()
    if (seen[key]) continue
    seen[key] = true
    out.push(s)
  }
  return out
}

export function mergeMemoryList(existing, incoming) {
  const cur = normalizeMemoryList(existing)
  const inc = normalizeMemoryList(incoming)
  const added = []
  let next = cur.slice()
  for (let i = 0; i < inc.length; i++) {
    const item = inc[i]
    const low = item.toLowerCase()
    let dup = false
    for (let j = 0; j < next.length; j++) {
      if (next[j].toLowerCase() === low) {
        dup = true
        break
      }
    }
    if (dup) continue
    // Replace singleton profile fields (name, age, birthday, city, role) when updated
    for (let p = 0; p < UNIQUE_MEM_PREFIXES.length; p++) {
      const pref = UNIQUE_MEM_PREFIXES[p]
      if (item.indexOf(pref) === 0) {
        next = next.filter((x) => x.indexOf(pref) !== 0)
        break
      }
    }
    next.unshift(item)
    added.push(item)
  }
  return {list: next.slice(0, MAX_AI_MEMORIES), added}
}

export function loadAiMemory(cb) {
  getJson("ai_memory", [], (raw) => {
    const arr = normalizeMemoryList(raw)
    if (typeof cb === "function") cb(arr)
  })
}

export function saveAiMemory(list, cb) {
  const safe = normalizeMemoryList(list)
  setJson("ai_memory", safe, (ok) => {
    if (typeof cb === "function") cb(!!ok, safe)
  })
}

export function mergeSyncedAiMemory(incoming, cb) {
  const mode = incoming && typeof incoming === "object" && incoming.mode === "merge" ? "merge" : "replace"
  const normInc = normalizeMemoryList(incoming)
  if (mode === "replace") {
    saveAiMemory(normInc, (ok, safe) => {
      if (typeof cb === "function") cb(!!ok, safe)
    })
    return
  }
  loadAiMemory((cur) => {
    const res = mergeMemoryList(cur, normInc)
    saveAiMemory(res.list, (ok, safe) => {
      if (typeof cb === "function") cb(!!ok, safe)
    })
  })
}

function hasAny(str, words) {
  for (let i = 0; i < words.length; i++) if (str.indexOf(words[i]) >= 0) return true
  return false
}

const ROLE_WORDS = "学生|高中生|大学生|研究生|博士|本科|初中生|大一|大二|大三|大四|高一|高二|高三|初一|初二|初三|程序员|开发者|工程师|前端|后端|全栈|设计师|老师|教师|医生|护士|律师|产品经理|运营|运维|美术|画师|音乐人|摄影师|自由职业|考研党|打工人|上班族|创业者|博主|up主".split("|")
const STYLE_WORDS = "简短|简洁|详细|中文|英文|英语|分点|直接|别用|不要|多用|温柔|毒舌|专业|幽默|口语".split("|")
const Q_ENDS = "吗|么|是不是|什么|怎么|为什么|多少|哪个|哪里|谁|能否|可以吗".split("|")
const BAD_CITIES = "这里|那里|家里|学校|公司|宿舍|手机|手表|手环".split("|")

export function extractMemoryItems(userText) {
  const raw = String(userText || "").trim()
  if (!raw || raw.length < 2 || raw.length > 260) return []
  const clauses = raw.split(/[。！!\n；;，,]+/)
  const out = []
  const pushItem = (s) => {
    const clean = String(s || "").trim().slice(0, 60)
    if (clean.length >= 2 && out.indexOf(clean) < 0 && out.length < 3) out.push(clean)
  }
  const rules = [
    [/^(?:以后请?|你可以)?(?:叫我|称呼我为?|我叫|我的名字[是叫])([^\s,.!?]{1,16})$/, "用户名字：", "什么|谁|哪个"],
    [/^(?:my name is|call me)\s+([A-Za-z0-9_-]{2,20})$/i, "用户名字："],
    [/^我?今年(\d{1,3})岁/, "年龄：", "", "岁"],
    [/^我的?生日[是在]([0-9一二三四五六七八九十月日号.\-/]{2,14})$/, "生日："],
    [/^我?(?:住在|生活在|在|来自)([\u4e00-\u9fff]{2,6})(?:工作|上学|读书|生活|定居|念书)$/, "所在城市：", BAD_CITIES],
    [/^我(?:住在|生活在|来自)([\u4e00-\u9fff]{2,6})$/, "所在城市：", BAD_CITIES],
    [/^我是([\u4e00-\u9fff]{2,5})人$/, "所在城市：", "什么|哪里|哪个|好|坏|新|老"],
    [/^我?对([^\s,.!?]{1,14})过敏$/, "过敏："],
    [/^我?(?:不吃|不喝|不喜欢|讨厌|忌口)([^\s,.!?]{1,18})$/, "忌口/不喜欢："],
    [/^我?[很非常比较最平时超]{0,2}(?:喜欢|爱吃|爱喝|爱玩|爱看|爱听)([^\s,.!?]{2,20})$/, "喜好："],
    [/^我(?:正在|最近在|准备|打算|在备考)(.{2,22})$/, "近期目标：", "问|想问|测试|看"]
  ]
  for (let i = 0; i < clauses.length && out.length < 3; i++) {
    const c = clauses[i].trim()
    if (c.length < 2 || c.length > 80) continue
    const mRem = c.match(/^(?:请|帮我)?(?:记住|记一下|记下来|记录一下)[：:\s]*(.+)$/)
    if (mRem && mRem[1] && mRem[1].trim().length >= 2) {
      pushItem(mRem[1].trim())
      continue
    }
    if (c.indexOf("?") >= 0 || c.indexOf("？") >= 0 || hasAny(c, ["请问", "帮我查", "搜索", "查一下"])) continue
    let isQ = false
    for (let q = 0; q < Q_ENDS.length; q++) if (c.endsWith(Q_ENDS[q])) isQ = true
    if (isQ) continue
    let hit = false
    for (let r = 0; r < rules.length; r++) {
      const m = c.match(rules[r][0])
      if (m && m[1]) {
        const deny = rules[r][2]
        const bad = deny ? (Array.isArray(deny) ? deny.indexOf(m[1]) >= 0 : deny.split("|").some((d) => m[1].indexOf(d) === 0)) : false
        if (!bad) {
          pushItem(rules[r][1] + m[1].trim() + (rules[r][3] || ""))
          hit = true
          break
        }
      }
    }
    if (hit) continue
    const mRole = c.match(/^我(?:是一名|是一个|在读|正在读|从事|做|是)([\u4e00-\u9fffA-Za-z0-9]{2,16})$/)
    if (mRole && mRole[1] && hasAny(mRole[1].toLowerCase(), ROLE_WORDS)) {
      pushItem("身份：" + mRole[1])
      continue
    }
    const mStyle = c.match(/^(?:以后|回复时|回答时)[请都]?(.{2,22})$/)
    if (mStyle && mStyle[1] && hasAny(mStyle[1], STYLE_WORDS)) pushItem("回复偏好：" + mStyle[1].trim())
  }
  return out
}

export function extractMemoryItem(userText) {
  const list = extractMemoryItems(userText)
  return list.length ? list[0] : ""
}

const GREET_SET = "你好|您好|早安|早上好|晚安|嗨|哈喽|hello|hi|hey|在吗".split("|")
const RECALL_ALL = "记得|回忆|忘了吗|了解我|你知道我|关于我|个人资料|我的信息|我是谁|我叫什么|我几岁|我多大了".split("|")
const MEM_DOMAINS = [
  ["吃|喝|菜|饭|咖啡|奶茶|茶|面|火锅|烧烤|外卖|餐厅|食谱|早餐|午餐|晚餐|零食|甜品|点单|过敏|忌口", "忌口|不喜欢|过敏|吃|喝|咖啡|奶茶|茶|菜|饭|辣|甜|酒"],
  ["天气|下雨|气温|穿衣|本地|附近|这边|出发|旅游|交通|地铁|高铁", "所在城市：|住在|生活|工作"],
  ["学习|考试|备考|复习|计划|日程|安排|作业|工作|面试|代码|编程|英语|日语|考研|目标", "近期目标：|身份：|学|考|工作|程序|开发|学生|英语|日语"],
  ["游戏|玩什么|听歌|电影|动漫|小说|看什么|无聊|抽卡|干员", "喜好：|玩|看|听|游戏|动漫|歌"],
  ["叫我|名字|称呼|岁|生日|礼物|星座", "用户名字：|年龄：|生日："]
]

export function selectRelevantMemories(userText, memoryList) {
  const list = Array.isArray(memoryList) ? memoryList : []
  const q = String(userText || "").trim()
  if (!list.length || !q) return []
  const ql = q.toLowerCase()
  const qClean = ql.replace(/[!！~～。.\s]/g, "")
  if (GREET_SET.indexOf(qClean) >= 0) {
    return list.filter((m) => m.indexOf("用户名字：") === 0 || m.indexOf("回复偏好：") === 0).slice(0, 2)
  }
  if (hasAny(q, RECALL_ALL)) return list.slice(0, 8)
  const out = []
  for (let i = 0; i < list.length && out.length < 6; i++) {
    const m = String(list[i] || "")
    let hit = false
    for (let d = 0; d < MEM_DOMAINS.length; d++) {
      if (hasAny(q, MEM_DOMAINS[d][0].split("|")) && hasAny(m, MEM_DOMAINS[d][1].split("|"))) {
        hit = true
        break
      }
    }
    if (!hit) {
      const sep = Math.max(m.indexOf("："), m.indexOf(":"))
      const body = (sep > 0 && sep <= 8 ? m.slice(sep + 1) : m).toLowerCase()
      const en = body.match(/[a-z0-9]{2,}/g) || []
      for (let w = 0; w < en.length; w++) if (ql.indexOf(en[w]) >= 0) hit = true
      if (!hit) {
        const cjk = body.replace(/[^\u4e00-\u9fff]/g, "")
        for (let c = 0; c + 1 < cjk.length; c++) {
          if (q.indexOf(cjk.slice(c, c + 2)) >= 0) {
            hit = true
            break
          }
        }
      }
    }
    if (hit && out.indexOf(m) < 0) out.push(m)
  }
  if (!out.length && hasAny(q, ["适合我", "按我的", "帮我推荐", "给我推荐"])) return list.slice(0, 4)
  return out
}

export function loadAiStats(cb) {
  getJson("ai_stats", {}, (raw) => {
    const obj = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
    if (typeof cb === "function") cb(obj)
  })
}

export function recordAiUsage(model, inTok, outTok, cb) {
  const mKey = String(model || "default").trim() || "default"
  loadAiStats((stats) => {
    const cur = stats[mKey] && typeof stats[mKey] === "object" ? stats[mKey] : {calls: 0, inTok: 0, outTok: 0}
    cur.calls = (Number(cur.calls) || 0) + 1
    cur.inTok = (Number(cur.inTok) || 0) + Math.max(0, Number(inTok) || 0)
    cur.outTok = (Number(cur.outTok) || 0) + Math.max(0, Number(outTok) || 0)
    stats[mKey] = cur
    setJson("ai_stats", stats, () => {
      if (typeof cb === "function") cb(stats)
    })
  })
}

export function buildChatEndpoint(baseUrl) {
  let u = String(baseUrl || "").trim().replace(/\/+$/, "")
  if (!u) return ""
  if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "")
  if (/\/chat\/completions$/i.test(u)) return u
  if (/\/v\d+$/i.test(u)) return u + "/chat/completions"
  return u + "/v1/chat/completions"
}

export function directAiChat(provider, messages, cb) {
  if (!provider || !provider.baseUrl || !provider.apiKey) {
    cb({ok: false, error: "请先通过 AstroBox 插件同步 API 地址与 Key"})
    return
  }
  const url = buildChatEndpoint(provider.baseUrl)
  if (!url) {
    cb({ok: false, error: "API 地址无效"})
    return
  }
  const t0 = Date.now()
  let settled = false
  let timer = setTimeout(() => {
    if (settled) return
    settled = true
    cb({ok: false, error: "直连请求超时，建议切换插件代理联网"})
  }, 35000)
  const done = (res) => {
    if (settled) return
    settled = true
    if (timer) {
      clearTimeout(timer)
      timer = null
    }
    cb(res)
  }
  try {
    fetch.fetch({
      url,
      method: "POST",
      responseType: "text",
      header: {
        "Content-Type": "application/json",
        Authorization: "Bearer " + provider.apiKey,
        "User-Agent": "SparkBox-Vela/1.0"
      },
      data: JSON.stringify({
        model: provider.model || "gpt-4o-mini",
        messages,
        max_tokens: 768,
        temperature: 0.7
      }),
      success(res) {
        const code = res && res.code !== undefined ? Number(res.code) : 200
        const raw = res ? res.data : null
        let obj = raw && typeof raw === "object" ? raw : null
        if (!obj) {
          try {
            obj = JSON.parse(String(raw || ""))
          } catch (e) {
            done({ok: false, error: "响应解析失败 (HTTP " + code + ")"})
            return
          }
        }
        if (code < 200 || code >= 300) {
          const msg = (obj && obj.error && obj.error.message) || "HTTP " + code
          done({ok: false, error: String(msg).slice(0, 80)})
          return
        }
        const ch = obj && Array.isArray(obj.choices) && obj.choices[0]
        const msgObj = ch && ch.message
        let content = ""
        if (msgObj) {
          if (typeof msgObj.content === "string" && msgObj.content.trim()) {
            content = msgObj.content.trim()
          } else if (Array.isArray(msgObj.content)) {
            content = msgObj.content.map((x) => (x && x.text) || "").join("").trim()
          }
          if (!content && typeof msgObj.reasoning_content === "string") {
            content = msgObj.reasoning_content.trim()
          }
        }
        if (!content && ch && typeof ch.text === "string") content = ch.text.trim()
        if (!content) {
          done({ok: false, error: "模型未返回文本内容"})
          return
        }
        const usage = (obj && obj.usage) || {}
        done({
          ok: true,
          model: String(obj.model || provider.model || ""),
          content,
          inTok: Number(usage.prompt_tokens) || 0,
          outTok: Number(usage.completion_tokens) || 0,
          ms: Date.now() - t0
        })
      },
      fail(data, code) {
        done({ok: false, error: "直连失败(" + (code !== undefined ? code : String(data || "无网络")) + ")，请切插件联网"})
      }
    })
  } catch (e) {
    done({ok: false, error: String((e && e.message) || e || "直连异常")})
  }
}
