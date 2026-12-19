import {getJson, setJson, loadSettings, saveSettings} from "./storage"
import {getBatteryInfo, vibrateShort, vibrateLong} from "./hw-core"

const TOOLS_STR =
  "todo:待办,notes:笔记,mood:静心轨迹,water:饮水,caffeine:咖啡,habits:打卡,targets:倒数,passbox:票夹,flashlight:手电,pomodoro:番茄,calculator:计算,calendar:日历,live-feed:资讯,ebook:电子书,muyu:木鱼,deskclock:时钟,breathe:呼吸,settings:设置,storage:存储"

const MSC = "开心85喜爱82兴奋90自信88期待80满足75感动80平静70思考55惊讶60难过25生气15疲惫35焦虑20孤独30压力20"
const CLOUD_P = "|read_memory|write_memory|web_search|calc_math|"
const OP_PM = "|add_todo:write_todos|done_todo:write_todos|del_todo:write_todos|add_note:write_notes|log_mood:write_mood|log_water:write_water|set_water_goal:write_water|log_caffeine:write_caffeine|checkin_habit:write_habits|add_habit:write_habits|add_target:write_targets|add_passbox:write_passbox|open_tool:open_tool|vibrate:device_ctrl|set_haptic:device_ctrl|"

function opPerm(op) {
  const k = "|" + op + ":"
  const i = OP_PM.indexOf(k)
  return i < 0 ? "" : OP_PM.slice(i + k.length, OP_PM.indexOf("|", i + k.length))
}

const str = (v, n, d) => String(v || d || "").trim().slice(0, n)
const clamp = (v, a, b, d) => { const n = v === "" || v === null || v === undefined ? NaN : Number(v); return Math.max(a, Math.min(b, Math.round(Number.isFinite(n) ? n : d))) }
const p2 = (n) => (n < 10 ? "0" + n : "" + n)
function fmtDay(ms, tm) {
  const d = new Date(ms)
  const s = d.getFullYear() + "-" + p2(d.getMonth() + 1) + "-" + p2(d.getDate())
  return tm ? s + " " + p2(d.getHours()) + ":" + p2(d.getMinutes()) : s
}
function moodAvg(arr) {
  if (!Array.isArray(arr) || !arr.length) return 0
  let ws = 0, wt = 0
  for (let i = 0; i < arr.length; i++) {
    const m = arr[i], ts = m && Array.isArray(m.types) ? m.types : String((m && m.type) || "").split("、")
    let s = 0, c = 0
    for (let j = 0; j < ts.length; j++) {
      const t = ts[j], p = t && t.length === 2 ? MSC.indexOf(t) : -1
      if (p >= 0 && p % 4 === 0) { s += Number(MSC.slice(p + 2, p + 4)); c++ }
    }
    const w = arr.length - i
    ws += (c ? s / c : 50) * w; wt += w
  }
  return clamp(wt ? ws / wt : 50, 0, 100, 50)
}

export function permOk(denied, id) {
  const d = Array.isArray(denied) ? denied : []
  return d.indexOf(id) < 0 && (CLOUD_P.indexOf("|" + id + "|") >= 0 || d.indexOf("master") < 0)
}

export function appendAiLogs(entries, cb) {
  const arr = []
  if (Array.isArray(entries)) {
    for (let i = 0; i < entries.length; i++) if (entries[i] && entries[i].act) arr.push(entries[i])
  }
  if (!arr.length) return cb && cb()
  getJson("ai_audit_log", null, function (raw) {
    const box = raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {seq: 0, items: []}
    let seq = Number(box.seq) || 0
    const items = Array.isArray(box.items) ? box.items.slice(0, 50) : []
    const now = Date.now()
    for (let i = 0; i < arr.length; i++) {
      const e = arr[i]
      items.unshift({
        seq: ++seq,
        ts: Number(e.ts) || now,
        src: str(e.src, 4, "pl"),
        act: str(e.act, 20),
        res: str(e.res, 8, "ok"),
        rsn: str(e.rsn, 12, e.res === "denied" ? "perm" : "ok"),
        perm: str(e.perm, 20),
        note: str(e.note, 40)
      })
    }
    setJson("ai_audit_log", {seq, items: items.slice(0, 50)}, cb)
  })
}

function cafStats(arr, now) {
  let a = 0
  let t = 0
  const td = fmtDay(now)
  for (let i = 0; i < arr.length; i++) {
    const e = arr[i]
    if (!e || typeof e.ts !== "number" || e.ts > now) continue
    const mg = Number(e.mg) || 0
    const h = (now - e.ts) / 3600000
    if (mg > 0 && h <= 48) a += mg * Math.pow(0.5, h / 5)
    if (fmtDay(e.ts) === td) t += mg
  }
  return [Math.round(a), Math.round(t)]
}

export function resolveWatchTool(q) {
  const s = str(q, 32).toLowerCase()
  if (!s) return null
  const alias = s === "calc" ? "calculator" : s === "livefeed" ? "live-feed" : /心情|情绪|静心/.test(s) ? "mood" : s
  const rows = TOOLS_STR.split(",")
  for (let i = 0; i < rows.length; i++) {
    const p = rows[i].split(":")
    const uri = "/pages/" + p[0]
    if (alias === p[0] || alias === uri || p[1].indexOf(alias) >= 0 || alias.indexOf(p[1].slice(0, 2)) >= 0) {
      return {id: p[0], name: p[1], uri}
    }
  }
  return null
}

export function collectWatchContext(dOrCb, mCb) {
  const denied = typeof dOrCb === "function" ? [] : Array.isArray(dOrCb) ? dOrCb : []
  const cb = typeof dOrCb === "function" ? dOrCb : mCb
  if (!permOk(denied, "master")) return cb && cb({})
  const ctx = {}
  const bag = {}
  const td = fmtDay(Date.now())
  const ok = {}
  const defs = "water_log:read_water,caffeine_log:read_caffeine,todos:read_todos,habits:read_habits,notes:read_notes,mood_records:read_mood,targets:read_targets,passbox:read_passbox".split(",")
  const keys = []
  for (let i = 0; i < defs.length; i++) {
    const kv = defs[i].split(":")
    if (permOk(denied, kv[1])) { keys.push(kv[0]); ok[kv[0]] = 1 }
  }
  const rBat = permOk(denied, "read_battery")
  let left = keys.length + (rBat ? 1 : 0) + (ok.water_log ? 1 : 0)
  if (!left) return cb && cb(ctx)

  function fin() {
    if (--left > 0) return
    const tk = (a, n, fn) => { const r = []; if (Array.isArray(a)) for (let i = 0; i < a.length && r.length < n; i++) { const v = a[i] && fn(a[i]); if (v) r.push(v) } return r }
    if (ok.water_log) ctx.water = bag.water_log && bag.water_log.date === td ? Number(bag.water_log.ml) || 0 : 0
    if (ok.caffeine_log) { const cf = cafStats(Array.isArray(bag.caffeine_log) ? bag.caffeine_log : [], Date.now()); if (cf[0] || cf[1]) ctx.caf = cf[0] + "mg残留/" + cf[1] + "mg今日" }
    if (ok.todos) {
      const tds = Array.isArray(bag.todos) ? bag.todos : [], o = tk(tds, 40, (x) => !x.done && str(x.text, 16))
      ctx.todoOpen = o.length; if (tds.length) ctx.todos = o.slice(0, 6).join(",") || "(全完)"
    }
    if (ok.habits) { const hs = tk(bag.habits, 5, (h) => (h.lastDate === td ? "[v]" : "[ ]") + str(h.name, 10)); if (hs.length) ctx.habits = hs.join(",") }
    if (ok.notes) { const ns = tk(bag.notes, 4, (n) => str(n.title || n.content, 14)); if (ns.length) ctx.notes = ns.join(",") }
    if (ok.mood_records && Array.isArray(bag.mood_records) && bag.mood_records.length) {
      const ms = bag.mood_records, top = tk(ms, 3, (m) => m.type && String(m.time || "").slice(5, 16) + "[" + str(m.type, 10) + "]" + (m.text ? str(m.text, 10) : ""))
      ctx.mood = "评分" + moodAvg(ms) + "|共" + ms.length + "条|" + top.join(";")
    }
    if (ok.targets) { const ts = tk(bag.targets, 4, (t) => str(t.name, 10) + "(" + (t.date || "") + ")"); if (ts.length) ctx.targets = ts.join(",") }
    if (ok.passbox) { const ps = tk(bag.passbox, 3, (x) => !x.done && (x.place || "") + ":" + (x.code || "")); if (ps.length) ctx.pass = ps.join(",") }
    cb && cb(ctx)
  }

  if (rBat) getBatteryInfo(function (b) { if (b && b.supported) ctx.bat = b.level + "%" + (b.charging ? "充" : ""); fin() })
  if (ok.water_log) loadSettings(function (c) { ctx.wGoal = Number(c && c.waterGoal) || 2000; fin() })
  for (let i = 0; i < keys.length; i++) { const k = keys[i]; getJson(k, null, function (v) { bag[k] = v; fin() }) }
}

export function buildDirectAgentHint(c, d, canMem) {
  c = c || {}
  const p = []
  if (c.water !== undefined) p.push("饮水" + c.water + "/" + (c.wGoal || 2000) + "ml")
  "bat|电量,caf|咖啡:,todos|待办:,habits|打卡:,notes|笔记:,mood|静心:,targets|倒数:,pass|票夹:".split(",").forEach((x) => { const kv = x.split("|"); if (c[kv[0]]) p.push(kv[1] + c[kv[0]]) })
  const ops = OP_PM.replace(/:[^|]+/g, "").slice(1, -1).replace(/\|/g, ",")
  return (p.length ? "\n【状态】" + p.join("|") : "") + (Array.isArray(d) && d.length ? "\n【禁用】" + d.join(",") : "") + '\n【Agent】附[[ACT:{"op":"..."}]]执行:' + ops + (canMem === false ? "。" : ";记记忆附[[MEM:内容]]。")
}

export function extractInlineActions(text) {
  const actions = []
  const content = String(text || "")
    .replace(/\[\[ACT[:：]\s*(\{[^\n]{4,240}?\})\s*\]\]/g, function (_, g1) {
      try {
        const o = JSON.parse(g1)
        if (o && o.op && actions.length < 6) actions.push(o)
      } catch (e) {}
      return ""
    })
    .replace(/\n{3,}/g, "\n\n")
    .trim()
  return {content, actions}
}

function runOne(act, done) {
  const op = str(act && act.op, 20), now = Date.now(), td = fmtDay(now), rnd = Math.floor(Math.random() * 99)
  const okD = (m, n, t) => done(m, t || null, "ok", "ok", n || ""), skD = (r) => done("", null, "skip", r || "invalid")

  if (op === "open_tool") {
    const t = act.uri && act.name ? {id: act.tool || "", name: String(act.name), uri: String(act.uri)} : resolveWatchTool(act.tool || act.name)
    return t ? okD("打开工具: " + t.name, t.name, t) : done("未找到工具", null, "fail", "not_found")
  }
  if (op === "vibrate") { const lg = act.mode === "long"; lg ? vibrateLong(true) : vibrateShort(true); return okD("触发震动", lg ? "长震" : "短震") }
  if (op === "set_haptic") { const on = act.on !== false && act.value !== "off" && act.value !== false; return saveSettings({haptic: on}, () => okD(on ? "开启震动" : "关闭震动", on ? "开启" : "关闭")) }
  if (op === "set_water_goal") { const ml = clamp(act.ml || act.value, 500, 5000, 2000); return saveSettings({waterGoal: ml}, () => okD("饮水目标 " + ml + "ml", ml + "ml")) }
  if (op === "log_water") {
    const ml = clamp(act.ml, 0, 2000, 250)
    return getJson("water_log", {date: "", ml: 0}, (w) => {
      const nx = ml === 0 ? 0 : (w && w.date === td ? Number(w.ml) || 0 : 0) + ml
      setJson("water_log", {date: td, ml: nx}, () => okD(ml === 0 ? "饮水归零" : "饮水 +" + ml + "ml (今日" + nx + "ml)", ml === 0 ? "归零" : "+" + ml + "ml"))
    })
  }

  const km = {add_todo:["todos",40],done_todo:["todos",40],del_todo:["todos",40],add_note:["notes",30],log_mood:["mood_records",60],log_caffeine:["caffeine_log",40],checkin_habit:["habits",16],add_habit:["habits",16],add_target:["targets",20],add_passbox:["passbox",30]}
  if (!km[op]) return skD("unsupported")
  const [key, maxLen] = km[op], defVal = key === "habits" ? [{id: "h1", name: "早起喝温水", streak: 0, total: 0, lastDate: ""}] : []

  getJson(key, defVal, function (raw) {
    let l = Array.isArray(raw) ? raw.slice() : defVal.slice(), msg = "", rc = "ok", rsn = "ok", note = ""

    if (op === "add_todo") {
      const t = str(act.text || act.title, 48)
      if (!t) return skD()
      if (!l.some((x) => x && !x.done && x.text === t)) l.unshift({id: "td_" + now + "_" + rnd, text: t, done: false})
      msg = "添加待办: " + t; note = t.slice(0, 20)
    } else if (op === "done_todo" || op === "del_todo") {
      const q = str(act.text, 48).toLowerCase()
      if (!q) return skD()
      let hit = "", nl = []
      for (let i = 0; i < l.length; i++) {
        const x = l[i]
        if (!hit && x && String(x.text || "").toLowerCase().indexOf(q) >= 0) {
          if (op === "done_todo" && !x.done) { hit = x.text; nl.push(Object.assign({}, x, {done: true})); continue }
          if (op === "del_todo") { hit = x.text; continue }
        }
        nl.push(x)
      }
      l = nl; msg = hit ? (op === "done_todo" ? "完成待办: " : "删除待办: ") + hit : "未找到待办: " + q
      if (!hit) { rc = "fail"; rsn = "not_found" }
      note = (hit || q).slice(0, 20)
    } else if (op === "add_note") {
      const c = str(act.content || act.text, 320), t = str(act.title || c.slice(0, 12), 24, "AI 笔记")
      l.unshift({id: "n_" + now + "_" + rnd, title: t, content: c || t, updatedAt: now})
      msg = "保存笔记: " + t; note = t.slice(0, 18)
    } else if (op === "log_mood") {
      const sp = (v, n, rx) => { const a = Array.isArray(v) ? v : String(v || "").split(rx), o = []; for (let i = 0; i < a.length && o.length < 4; i++) { const z = str(a[i], n); if (z && o.indexOf(z) < 0) o.push(z) } return o }
      const types = sp(act.moods || act.types || act.type, 12, /[、,，;；\s]+/)
      if (!types.length) return skD()
      const texts = sp(act.texts || act.text || act.desc, 36, /[、,，;；|\n]+/), tp = types.join("、")
      l.unshift({id: "m_" + now + "_" + rnd, recordType: (act.recordType || act.record_type) === "daily" ? "daily" : "current", types, type: tp, texts, text: texts.join("、"), time: fmtDay(now, 1), ts: now})
      msg = "记录心情: " + tp + " (评分" + moodAvg(l) + ")"; note = tp.slice(0, 18)
    } else if (op === "log_caffeine") {
      const nm = str(act.name, 16, "咖啡"), mg = clamp(act.mg, 5, 400, 95), ago = clamp(act.ago || act.minutes_ago, 0, 720, 0)
      l = l.filter((e) => e && typeof e.ts === "number" && now - e.ts <= 172800000)
      l.unshift({id: "cf_" + now + "_" + rnd, name: nm, mg, ts: now - ago * 60000})
      msg = "记录" + nm + " +" + mg + "mg (体内" + cafStats(l, now)[0] + "mg)"; note = nm + " " + mg + "mg"
    } else if (op === "checkin_habit" || op === "add_habit") {
      const nm = str(act.name, 16)
      if (!nm) return skD()
      let f = l.find((x) => { const hn = str(x && x.name, 20); return hn && (hn.indexOf(nm) >= 0 || nm.indexOf(hn) >= 0) })
      if (!f) {
        if (op === "add_habit" && l.length >= maxLen) return done("习惯已达上限", null, "fail", "limit")
        f = {id: "h_" + now, name: nm, streak: 0, total: 0, lastDate: "", prevDate: "", prevStreak: 0}; l.unshift(f)
      }
      if (op === "checkin_habit" && f.lastDate !== td) {
        f.prevDate = f.lastDate || ""; f.prevStreak = Number(f.streak) || 0
        f.streak = f.lastDate === fmtDay(now - 86400000) ? f.prevStreak + 1 : 1
        f.total = (Number(f.total) || 0) + 1; f.lastDate = td
      }
      msg = op === "checkin_habit" ? "打卡「" + f.name + "」(连胜" + f.streak + "天)" : "新增习惯: " + f.name; note = f.name
    } else if (op === "add_target") {
      const nm = str(act.name, 16), dt = str(act.date, 10)
      if (!nm || !/^\d{4}-\d{2}-\d{2}$/.test(dt)) return done("日期需 YYYY-MM-DD", null, "fail", "invalid")
      l.unshift({id: "t_" + now, name: nm, date: dt, type: act.type === "anniversary" ? "anniversary" : "countdown"})
      msg = "添加倒数日: " + nm + "(" + dt + ")"; note = nm + " " + dt
    } else if (op === "add_passbox") {
      const code = str(act.code, 32), place = str(act.place, 20, "驿站")
      if (!code) return skD()
      l.unshift({id: "pb_" + now, kind: ["pickup", "train", "flight", "ticket"].indexOf(act.kind) >= 0 ? act.kind : "pickup", code, place, note: str(act.note, 40), done: false, ts: now})
      msg = "票夹: " + place + " " + code; note = place
    }

    setJson(key, l.slice(0, maxLen), () => done(msg, null, rc, rsn, note))
  })
}

export function executeAgentActions(actions, dOrCb, sOrCb, mCb) {
  const denied = typeof dOrCb === "function" ? [] : Array.isArray(dOrCb) ? dOrCb : []
  const src = typeof sOrCb === "string" ? sOrCb : "pl"
  const cb = typeof dOrCb === "function" ? dOrCb : typeof sOrCb === "function" ? sOrCb : mCb
  const list = Array.isArray(actions) ? actions.slice(0, 6) : []
  const traces = []
  const logs = []
  let openTarget = null
  let okCount = 0
  let idx = 0

  function next() {
    if (idx >= list.length) {
      if (okCount > 0) vibrateShort()
      return cb && cb({traces, openTarget, count: okCount, logs})
    }
    const act = list[idx++]
    const op = str(act && act.op, 20)
    const pId = opPerm(op)
    if (!pId) {
      logs.push({src, act: op || "unknown", res: "skip", rsn: "unsupported"})
      return next()
    }
    if (!permOk(denied, pId)) {
      const blk = denied.indexOf("master") >= 0 ? "master" : pId
      traces.push({k: "err", t: "已拦截: " + op + " (权限关闭)"})
      logs.push({src, act: op, res: "denied", rsn: "perm", perm: blk})
      return next()
    }
    runOne(act, function (msg, openObj, rc, rsn, note) {
      const ok = (rc || "ok") === "ok"
      if (ok) okCount++
      if (msg) traces.push({k: ok ? "ok" : "err", t: (ok ? "执行: " : "未执行: ") + msg})
      if (openObj) openTarget = openObj
      logs.push({src, act: op, res: rc || "ok", rsn: rsn || "ok", note: note || ""})
      next()
    })
  }
  next()
}
