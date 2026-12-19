import fetch from "@system.fetch"
import {getJson, setJson} from "./storage"

export const MAX_AI_PROVIDERS = 5
export const MAX_AI_SKILLS = 5
export const MAX_SKILL_CHARS = 1250
export const DEFAULT_AI_CONFIG = {
  connMode: "plugin", activeId: "", providers: [],
  systemPrompt: "你是SparkBox腕上AI助手，请用简洁中文回答。",
  memoryEnabled: true, autoMemory: true, webSearch: true, agentEnabled: true, agentDenied: [], kbType: "QWERTY"
}

const tr = (v, n) => String(v || "").trim().slice(0, n)

export function normalizeAiConfig(raw) {
  const b = Object.assign({}, DEFAULT_AI_CONFIG)
  if (!raw || typeof raw !== "object") return b
  b.connMode = raw.connMode === "fetch" ? "fetch" : "plugin"
  b.memoryEnabled = raw.memoryEnabled !== false
  b.autoMemory = raw.autoMemory !== false
  b.webSearch = raw.webSearch !== false
  b.agentEnabled = raw.agentEnabled !== false
  b.kbType = raw.kbType === "T9" ? "T9" : "QWERTY"
  const ad = []
  if (Array.isArray(raw.agentDenied)) {
    raw.agentDenied.forEach((x) => { const s = tr(x, 32); if (s && ad.length < 32 && ad.indexOf(s) < 0) ad.push(s) })
  } else {
    if (!b.agentEnabled) ad.push("master")
    if (!b.webSearch) ad.push("web_search")
  }
  b.agentDenied = ad
  if (typeof raw.systemPrompt === "string" && raw.systemPrompt.trim()) b.systemPrompt = tr(raw.systemPrompt, 320)
  const list = Array.isArray(raw.providers) ? raw.providers : [], clean = [], aid = String(raw.activeId || "")
  let hasAid = false
  for (let i = 0; i < list.length && clean.length < MAX_AI_PROVIDERS; i++) {
    const p = list[i]
    if (!p || typeof p !== "object") continue
    const baseUrl = tr(p.baseUrl || p.url, 180), model = tr(p.model, 64), apiKey = tr(p.apiKey || p.key, 220)
    if (!baseUrl && !model && !apiKey) continue
    const id = String(p.id || "p_" + (i + 1))
    if (aid && id === aid) hasAid = true
    clean.push({id, name: tr(p.name || model || "自定义接口", 24), baseUrl, apiKey, model: model || "gpt-4o-mini"})
  }
  b.providers = clean
  b.activeId = hasAid ? aid : clean.length ? clean[0].id : ""
  return b
}

export function getActiveProvider(cfg) {
  if (!cfg || !Array.isArray(cfg.providers) || !cfg.providers.length) return null
  return cfg.providers.find((p) => p.id === cfg.activeId) || cfg.providers[0]
}
let _cq = [], _cb = 0
function qCfg(fn) { _cq.push(fn); if (!_cb) { const r = () => { if (!_cq.length) return (_cb = 0); _cb = 1; _cq.shift()(r) }; r() } }
export function loadAiConfig(cb) { getJson("ai_config", null, (r) => cb && cb(normalizeAiConfig(r))) }
export function saveAiConfig(patch, cb) { qCfg((n) => loadAiConfig((c) => { const m = normalizeAiConfig(Object.assign({}, c, patch)); setJson("ai_config", m, (ok) => { n(); cb && cb(ok, m) }) })) }

export function mergeSyncedAiConfig(inc, cb) {
  qCfg((nxt) => loadAiConfig((cur) => {
    inc = inc && typeof inc === "object" ? inc : {}
    let providers = cur.providers
    if (Array.isArray(inc.providers)) {
      if (inc.mode === "replace") providers = inc.providers.slice(0, MAX_AI_PROVIDERS)
      else {
        const out = []
        inc.providers.concat(cur.providers).forEach((p) => {
          if (!p || typeof p !== "object" || out.length >= MAX_AI_PROVIDERS) return
          const u = tr(p.baseUrl || p.url, 180).toLowerCase(), m = tr(p.model, 64).toLowerCase()
          if ((u || m) && !out.some((e) => (p.id && e.id === p.id) || (u && m && String(e.baseUrl || "").toLowerCase() === u && String(e.model || "").toLowerCase() === m))) out.push(p)
        })
        providers = out
      }
    }
    const uW = inc.webSearch !== undefined, uA = inc.agentEnabled !== undefined, ws = uW ? inc.webSearch !== false : cur.webSearch, ag = uA ? inc.agentEnabled !== false : cur.agentEnabled
    const ad = (cur.agentDenied || []).filter((x) => (!uW || x !== "web_search") && (!uA || x !== "master"))
    if (uW && !ws) ad.push("web_search")
    if (uA && !ag) ad.push("master")
    const next = normalizeAiConfig(Object.assign({}, cur, {
      connMode: inc.connMode || cur.connMode || "plugin",
      autoMemory: inc.autoMemory !== undefined ? inc.autoMemory !== false : cur.autoMemory,
      webSearch: ws, agentEnabled: ag, agentDenied: ad,
      activeId: inc.activeId || cur.activeId, providers, systemPrompt: inc.systemPrompt || cur.systemPrompt
    }))
    setJson("ai_config", next, (ok) => { nxt(); cb && cb(ok, next) })
  }))
}

export function normalizeAiSkills(raw) {
  const src = raw && typeof raw === "object" ? raw : {}
  const list = Array.isArray(raw) ? raw : Array.isArray(src.items) ? src.items : Array.isArray(src.skills) ? src.skills : []
  const items = [], seen = Object.create(null)
  for (let i = 0; i < list.length && items.length < MAX_AI_SKILLS; i++) {
    const s = list[i]
    if (!s || typeof s !== "object") continue
    const prompt = tr(s.prompt || s.content, MAX_SKILL_CHARS)
    if (!prompt) continue
    const id = String(s.id || "sk_" + (i + 1)).slice(0, 28)
    if (seen[id]) continue
    seen[id] = 1
    const name = tr(s.name || s.title || "Skill " + (i + 1), 20)
    items.push({id, name, desc: tr(s.desc || s.description || name, 48), cat: s.cat === "persona" ? "persona" : "skill", prompt})
  }
  const activeIds = (Array.isArray(src.activeIds) ? src.activeIds : src.activeId ? [src.activeId] : []).map((x) => String(x || "")).filter((id, i, a) => id && seen[id] && a.indexOf(id) === i).slice(0, MAX_AI_SKILLS)
  return {activeId: activeIds[0] || "", activeIds, items, updatedAt: Number(src.updatedAt) || Date.now()}
}

export function loadAiSkills(cb) { getJson("ai_skills", null, (r) => cb && cb(normalizeAiSkills(r))) }
export function mergeSyncedAiSkills(inc, cb) {
  const norm = normalizeAiSkills(inc)
  if ((inc && inc.mode === "replace") || !norm.items.length) return setJson("ai_skills", norm, (ok) => cb && cb(!!ok, norm))
  loadAiSkills((cur) => {
    const items = [], incIds = Object.create(null)
    norm.items.forEach((s) => { incIds[s.id] = 1 })
    norm.items.concat(cur.items).forEach((s) => { if (items.length < MAX_AI_SKILLS && !items.some((x) => x.id === s.id || x.name === s.name)) items.push(s) })
    const oldKeep = cur.activeIds.filter((id) => !incIds[id])
    const next = normalizeAiSkills({activeIds: norm.activeIds.concat(oldKeep), items, updatedAt: Date.now()})
    setJson("ai_skills", next, (ok) => cb && cb(!!ok, next))
  })
}

export function getActiveSkills(st) {
  if (!st || !Array.isArray(st.items)) return []
  const ids = Array.isArray(st.activeIds) ? st.activeIds : st.activeId ? [st.activeId] : []
  return ids.slice(0, MAX_AI_SKILLS).map((id) => st.items.find((x) => x.id === id)).filter(Boolean)
}

export function composeSystemPrompt(cfg, sks, memList, cross) {
  let sys = (cfg && cfg.systemPrompt) || DEFAULT_AI_CONFIG.systemPrompt
  const src = Array.isArray(sks) ? sks : sks ? [sks] : [], list = []
  for (let i = 0; i < src.length; i++) if (src[i] && src[i].prompt) list.push(src[i])
  if (list.length === 1) sys = "【技能：" + list[0].name + "】\n" + String(list[0].prompt).slice(0, MAX_SKILL_CHARS) + "\n（简洁回复）"
  else if (list.length > 1) {
    const cap = Math.min(MAX_SKILL_CHARS, Math.max(360, Math.floor(2200 / list.length))), p = ["【激活" + list.length + "技能】"]
    for (let i = 0; i < list.length; i++) p.push((i + 1) + ".[" + list[i].name + "]：" + String(list[i].prompt).slice(0, cap))
    sys = p.join("\n") + "\n（综合简洁回复）"
  }
  if (!cfg || cfg.memoryEnabled !== false) {
    if (Array.isArray(memList) && memList.length) sys += "\n已记住：" + memList.join("；")
    if (cross) sys += "\n脉络：" + String(cross).slice(0, 260)
  }
  return sys
}

export function loadAiSessions(cb) { getJson("ai_sessions", [], (r) => cb && cb(Array.isArray(r) ? r : [])) }
export function saveAiSessions(list, cb) { setJson("ai_sessions", Array.isArray(list) ? list.slice(0, 10) : [], cb) }

const MAX_MEM = 24
const UNIQ_P = "用户名字：|年龄：|生日：|所在城市：|身份："
const CORE_P = "用户名字：|回复偏好：|身份：|所在城市：|近期目标："
const BAD_LOC = "这里|那里|家里|学校|公司|宿舍|手机|手表"

export function normalizeMemoryList(raw) {
  const src = Array.isArray(raw) ? raw : raw && Array.isArray(raw.items) ? raw.items : []
  const out = [], seen = Object.create(null)
  for (let i = 0; i < src.length && out.length < MAX_MEM; i++) {
    const s = String(typeof src[i] === "string" ? src[i] : (src[i] && (src[i].text || src[i].content)) || "").replace(/[\r\n]+/g, " ").trim().slice(0, 60)
    const k = s.toLowerCase()
    if (s.length >= 2 && !seen[k]) { seen[k] = 1; out.push(s) }
  }
  return out
}

export function mergeMemoryList(existing, incoming) {
  const next = normalizeMemoryList(existing).slice(), inc = normalizeMemoryList(incoming), added = []
  for (let i = 0; i < inc.length; i++) {
    const item = inc[i], low = item.toLowerCase()
    let dup = 0; for (let j = 0; j < next.length; j++) if (next[j].toLowerCase() === low) { dup = 1; break }
    if (dup) continue
    const up = matchPref(item, UNIQ_P)
    if (up) for (let j = next.length - 1; j >= 0; j--) if (next[j].indexOf(up) === 0) next.splice(j, 1)
    next.unshift(item); added.push(item)
  }
  return {list: next.slice(0, MAX_MEM), added}
}

export function loadAiMemory(cb) { getJson("ai_memory", [], (r) => cb && cb(normalizeMemoryList(r))) }
export function saveAiMemory(list, cb) { const safe = normalizeMemoryList(list); setJson("ai_memory", safe, (ok) => cb && cb(!!ok, safe)) }
export function mergeSyncedAiMemory(inc, cb) {
  const norm = normalizeMemoryList(inc)
  if (!inc || inc.mode !== "merge") return saveAiMemory(norm, cb)
  loadAiMemory((cur) => saveAiMemory(mergeMemoryList(cur, norm).list, cb))
}

const hasAny = (s, w) => w.split("|").some((x) => s.indexOf(x) >= 0)
const matchPref = (s, w) => w.split("|").find((x) => s.indexOf(x) === 0) || ""
const matchEnd = (s, w) => w.split("|").find((x) => s.endsWith(x)) || ""

const MEM_P = [
  "以后请叫我|以后叫我|称呼我|叫我|我叫|我的名字是|my name is |call me >用户名字：>什么|谁|哪个",
  "我的生日是|我生日是|生日是|生日在>生日：>",
  "我住在|我生活在|我来自|住在|生活在>所在城市：>",
  "我对|对>过敏：>>过敏",
  "我不吃|我不喝|我不喜欢|我讨厌|我忌口|忌口>忌口/不喜欢：>",
  "我很喜欢|我非常喜欢|我最喜欢|我喜欢|我爱吃|我爱喝|我爱玩|我爱看>喜好：>",
  "我正在|我最近在|我准备|我打算|我在备考|我在做|我在学>近期目标：>问|想问|测试|看"
]

export function extractMemoryItems(userText) {
  const raw = String(userText || "").trim()
  if (raw.length < 2 || raw.length > 260) return []
  const out = [], clauses = raw.split(/[。！!\n；;，,]+/), remP = "请记住|帮我记住|记住|记一下|记下来", cityE = "工作|上学|读书|生活|定居"
  for (let i = 0; i < clauses.length && out.length < 3; i++) {
    const c = clauses[i].trim()
    if (c.length < 2 || c.length > 80) continue
    let v = "", rp = matchPref(c, remP)
    if (rp) v = c.slice(rp.length).replace(/^[：:\s]+/, "").trim()
    else if (!/[?？]/.test(c) && !hasAny(c, "请问|帮我查|搜索|查一下") && !matchEnd(c, "吗|么|是不是|什么|怎么|为什么|多少|哪个|哪里|谁|能否")) {
      const mAge = c.match(/^我?今年(\d{1,3})岁$/)
      if (mAge) v = "年龄：" + mAge[1] + "岁"
      else if (/^我?在/.test(c) && matchEnd(c, cityE)) {
        const end = matchEnd(c, cityE), ct = c.slice(c[0] === "我" ? 2 : 1, -end.length)
        if (ct.length >= 2 && ct.length <= 6 && !hasAny(ct, BAD_LOC)) v = "所在城市：" + ct
      } else if (/^我是.{2,5}人$/.test(c) && !hasAny(c.slice(2, -1), "什么|哪里|哪个|好|坏|新|老")) v = "所在城市：" + c.slice(2, -1)
      if (!v) {
        const cl = c.toLowerCase()
        for (let r = 0; r < MEM_P.length; r++) {
          const sp = MEM_P[r].split(">")
          if (sp[3] && !c.endsWith(sp[3])) continue
          const pf = matchPref(cl, sp[0])
          if (!pf) continue
          let val = c.slice(pf.length, sp[3] ? -sp[3].length : c.length).replace(/[，,。.!！?？\s]+$/g, "").trim()
          if (sp[1] === "所在城市：") { const e = matchEnd(val, cityE); if (e) val = val.slice(0, -e.length); if (hasAny(val, BAD_LOC)) continue }
          if (val && val.length <= 22 && (!sp[2] || !matchPref(val, sp[2]))) { v = sp[1] + val; break }
        }
      }
      if (!v) {
        const rpf = matchPref(c, "我是一名|我是一个|我在读|我从事|我做|我是"), spf = !rpf && matchPref(c, "以后请|以后都|以后|回复时|回答时")
        if (rpf) { const t = c.slice(rpf.length).trim(); if (t.length >= 2 && t.length <= 16 && hasAny(t.toLowerCase(), "学生|高中|大学|研究|博士|本科|程序|开发|工程|设计|老师|教师|医生|律师|产品|运营|画师|考研|上班|创业|博主")) v = "身份：" + t }
        else if (spf) { const t = c.slice(spf.length).trim(); if (t.length >= 2 && t.length <= 22 && hasAny(t, "简短|简洁|详细|中文|英文|分点|直接|别用|不要|多用|温柔|毒舌|专业|幽默|口语")) v = "回复偏好：" + t }
      }
    }
    const clean = v.trim().slice(0, 60)
    if (clean.length >= 2 && out.indexOf(clean) < 0) out.push(clean)
  }
  return out
}

const GREET_S = "|你好|您好|早安|晚安|嗨|哈喽|hello|hi|在吗|"
const RECALL_A = "记得|回忆|忘了吗|了解我|关于我|我是谁|我叫什么|我几岁"
const PAST_R = "上次|之前|刚才|前面|接着|继续|聊过|说过|昨天|上个对话"
const PERS_C = "我|咱|帮我|给我|推荐|规划|安排|适合|怎么办|陪我|聊聊"
const MEM_D = [
  "吃|喝|菜|饭|咖啡|奶茶|茶|火锅|外卖|零食|过敏|忌口>忌口|不喜欢|过敏|吃|喝|咖啡|奶茶|茶|菜|饭",
  "天气|下雨|气温|穿衣|本地|附近|旅游|交通>所在城市：|住在|生活|工作",
  "学习|考试|备考|复习|计划|日程|工作|面试|代码|编程|考研|目标>近期目标：|身份：|学|考|工作|程序|开发|学生",
  "游戏|听歌|电影|动漫|小说|无聊|抽卡>喜好：|玩|看|听|游戏|动漫|歌",
  "叫我|名字|称呼|岁|生日|礼物>用户名字：|年龄：|生日："
]

function overlapScore(q, text) {
  const ql = q.toLowerCase(), tl = String(text || "").toLowerCase()
  let sc = 0
  const en = tl.match(/[a-z0-9]{2,}/g) || []
  for (let i = 0; i < en.length; i++) if (ql.indexOf(en[i]) >= 0) sc += 2
  const cjk = tl.replace(/[^\u4e00-\u9fff]/g, "")
  for (let i = 0; i + 1 < cjk.length; i++) if (q.indexOf(cjk.slice(i, i + 2)) >= 0) sc += 1
  return sc
}

export function selectRelevantMemories(userText, memoryList, isNew) {
  const list = Array.isArray(memoryList) ? memoryList : [], q = String(userText || "").trim()
  if (!list.length || !q) return []
  const out = [], add = (x) => { if (x && out.indexOf(x) < 0) out.push(x) }
  if (GREET_S.indexOf("|" + q.toLowerCase().replace(/[!！~～。.\s]/g, "") + "|") >= 0) {
    list.forEach((m) => { if (out.length < 4 && matchPref(m, CORE_P)) out.push(m) })
    return out
  }
  if (hasAny(q, RECALL_A)) return list.slice(0, 10)
  if (isNew || hasAny(q, PERS_C) || hasAny(q, PAST_R)) list.forEach((m) => { if (out.length < 4 && matchPref(String(m || ""), CORE_P)) add(m) })
  for (let i = 0; i < list.length && out.length < 8; i++) {
    const m = String(list[i] || ""), sep = Math.max(m.indexOf("："), m.indexOf(":"))
    if (MEM_D.some((d) => { const dm = d.split(">"); return hasAny(q, dm[0]) && hasAny(m, dm[1]) }) || overlapScore(q, sep > 0 && sep <= 8 ? m.slice(sep + 1) : m) > 0) add(m)
  }
  return !out.length && hasAny(q, "适合我|按我的|帮我推荐|给我推荐") ? list.slice(0, 5) : out
}

export function buildSessionSummary(msgs, title) {
  const arr = Array.isArray(msgs) ? msgs : []
  let u = "", a = ""
  for (let i = arr.length - 1; i >= 0 && (!u || !a); i--) {
    const m = arr[i], t = m && m.content ? String(m.content).replace(/\s+/g, " ").trim() : ""
    if (!t) continue
    if (!u && m.role === "user") u = t
    else if (!a && m.role === "assistant" && m.model !== "系统提示" && m.model !== "错误提示") a = t
  }
  if (!u) return ""
  const hd = title && title !== "新会话" && title !== "AI 助手" ? title.slice(0, 10) : u.slice(0, 12)
  return (hd + ":" + u.slice(0, 22) + (a ? "->" + a.slice(0, 28) : "")).slice(0, 56)
}

export function buildCrossSessionDigest(sessions, activeId, userText, isNew) {
  const list = Array.isArray(sessions) ? sessions : [], q = String(userText || "").trim()
  if (!list.length || !q) return {text: "", count: 0}
  const wants = hasAny(q, PAST_R), cands = []
  for (let i = 0; i < list.length && cands.length < 6; i++) {
    const s = list[i]
    if (!s || s.id === activeId || !Array.isArray(s.messages) || !s.messages.length) continue
    const sum = String(s.summary || buildSessionSummary(s.messages, s.title) || "").trim()
    if (sum) cands.push({sum, sc: overlapScore(q, sum + " " + (s.title || "")), rec: i})
  }
  if (!cands.length) return {text: "", count: 0}
  cands.sort(function (a, b) { return b.sc - a.sc || a.rec - b.rec })
  const picked = []
  const cap = wants ? 3 : 2
  for (let i = 0; i < cands.length && picked.length < cap; i++) if (wants || isNew || cands[i].sc > 0) picked.push(cands[i].sum)
  return {text: picked.join(" | ").slice(0, 220), count: picked.length}
}

export function extractInlineMemTags(content) {
  const mems = []
  const cleaned = String(content || "").replace(/\[\[MEM[:：]\s*([^\[\]\n]{2,64}?)\s*\]\]/g, (_, g1) => {
    const v = tr(String(g1 || "").replace(/[\r\n]+/g, " "), 60)
    if (v.length >= 2 && mems.indexOf(v) < 0) mems.push(v)
    return ""
  }).replace(/\n{3,}/g, "\n\n").trim()
  return {content: cleaned, mems}
}

export function recordAiUsage(model, inTok, outTok, cb) {
  const k = tr(model, 48) || "default"
  getJson("ai_stats", {}, (raw) => {
    const st = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {}
    const c = st[k] && typeof st[k] === "object" ? st[k] : {calls: 0, inTok: 0, outTok: 0}
    st[k] = {calls: (Number(c.calls) || 0) + 1, inTok: (Number(c.inTok) || 0) + Math.max(0, Number(inTok) || 0), outTok: (Number(c.outTok) || 0) + Math.max(0, Number(outTok) || 0)}
    setJson("ai_stats", st, () => cb && cb(st))
  })
}

export function buildChatEndpoint(baseUrl) {
  let u = String(baseUrl || "").trim().replace(/\/+$/, "")
  if (!u) return ""
  if (!/^https?:\/\//i.test(u)) u = "https://" + u.replace(/^\/+/, "")
  return /\/chat\/completions$/i.test(u) ? u : (/\/v\d+$/i.test(u) ? u : u + "/v1") + "/chat/completions"
}

export function directAiChat(prov, messages, cb) {
  if (!prov || !prov.baseUrl || !prov.apiKey) return cb({ok: false, error: "请先同步 API 配置"})
  const url = buildChatEndpoint(prov.baseUrl)
  if (!url) return cb({ok: false, error: "API 地址无效"})
  const t0 = Date.now()
  let settled = false
  const done = (r) => { if (!settled) { settled = true; clearTimeout(timer); cb(r) } }
  const timer = setTimeout(() => done({ok: false, error: "直连超时，请切插件联网"}), 35000)
  try {
    fetch.fetch({
      url, method: "POST", responseType: "text",
      header: {"Content-Type": "application/json", Authorization: "Bearer " + prov.apiKey},
      data: JSON.stringify({model: prov.model || "gpt-4o-mini", messages, max_tokens: 768, temperature: 0.7}),
      success(res) {
        const code = res && res.code !== undefined ? Number(res.code) : 200
        let obj = res && typeof res.data === "object" ? res.data : null
        if (!obj) try { obj = JSON.parse(String((res && res.data) || "")) } catch (e) { return done({ok: false, error: "解析失败 HTTP " + code}) }
        if (code < 200 || code >= 300) return done({ok: false, error: String((obj && obj.error && obj.error.message) || "HTTP " + code).slice(0, 80)})
        const ch = obj && Array.isArray(obj.choices) && obj.choices[0], m = ch && ch.message
        let c = m && typeof m.content === "string" ? m.content : m && Array.isArray(m.content) ? m.content.map((x) => (x && x.text) || "").join("") : ""
        c = (c.trim() || (m && m.reasoning_content) || (ch && ch.text) || "").trim()
        if (!c) return done({ok: false, error: "模型未返回文本"})
        const u = (obj && obj.usage) || {}
        done({ok: true, model: String(obj.model || prov.model || ""), content: c, inTok: Number(u.prompt_tokens) || 0, outTok: Number(u.completion_tokens) || 0, ms: Date.now() - t0})
      },
      fail(d, c) { done({ok: false, error: "直连失败(" + (c !== undefined ? c : String(d || "")) + ")"}) }
    })
  } catch (e) { done({ok: false, error: String((e && e.message) || e || "直连异常")}) }
}
