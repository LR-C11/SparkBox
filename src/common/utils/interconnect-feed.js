import app from "@system.app"
import brightness from "@system.brightness"
import interconnect from "@system.interconnect"
import router from "@system.router"
import {getDeviceProfile, initDeviceProfile} from "./device"
import {setJson} from "./storage"

let conn = null
let preferStrPayload = false
let routeGuardAt = 0
const listeners = []
const sessions = {}
const doneIds = []
const state = {connected: false, phase: "waiting_conn", itemName: "资讯", progress: 0, err: ""}

function markDone(k) {
  if (!k || doneIds.indexOf(k) >= 0) return
  doneIds.push(k)
  if (doneIds.length > 20) doneIds.shift()
}

function setAwake(on) {
  try {
    brightness.setKeepScreenOn({keepScreenOn: !!on})
  } catch (e) {}
}

function notify() {
  const snap = Object.assign({}, state)
  for (let i = 0; i < listeners.length; i++) {
    try {
      listeners[i](snap)
    } catch (e) {}
  }
}

function helloFields() {
  const p = getDeviceProfile()
  let ver = "1.0.69"
  let verCode = 169
  try {
    const info = app && typeof app.getInfo === "function" ? app.getInfo() : null
    if (info) {
      ver = String(info.versionName || ver)
      verCode = Number(info.versionCode) || verCode
    }
  } catch (e) {}
  return {
    app: "SparkBox",
    ver,
    verCode,
    cap: "chunk_ack,habit,ebook,ebook_v2,eb_turbo,eb_fec,timetable,backup,fx,passbox,todo,flashcards,marquee,album,map",
    model: p && p.info ? p.info.model : "Vela",
    shape: p ? p.shape : "rect",
    width: p ? p.width : 0,
    height: p ? p.height : 0
  }
}

function sendPacket(payload, cb) {
  if (!conn || typeof conn.send !== "function") {
    if (typeof cb === "function") cb(false)
    return false
  }
  const msg = Object.assign({v: 1, ts: Date.now()}, payload || {})
  const go = (useStr, fb) => {
    try {
      conn.send({
        data: useStr ? JSON.stringify(msg) : msg,
        success() {
          preferStrPayload = useStr
          state.connected = true
          if (typeof cb === "function") cb(true)
        },
        fail() {
          if (fb) return go(!useStr, false)
          if (typeof cb === "function") cb(false)
        }
      })
      return true
    } catch (e) {
      if (fb) return go(!useStr, false)
      if (typeof cb === "function") cb(false)
      return false
    }
  }
  return go(preferStrPayload, true)
}

function saveFeed(data, done) {
  if (!data || typeof data !== "object") return done(false, "资讯数据无效")
  const tasks = []
  if (data.weather && typeof data.weather === "object" && data.weather.city) tasks.push({k: "live_weather", v: data.weather})
  if (Array.isArray(data.news) && data.news.length > 0) tasks.push({k: "live_news", v: data.news})
  if (Array.isArray(data.stocks) && data.stocks.length > 0) tasks.push({k: "live_stocks", v: data.stocks})
  if (!tasks.length) return done(false, "同步内容为空")
  let left = tasks.length
  let dataOk = false
  for (let i = 0; i < tasks.length; i++) {
    setJson(tasks[i].k, tasks[i].v, (ok) => {
      if (ok) dataOk = true
      if (--left <= 0) {
        if (dataOk) setJson("live_feed_meta", {updatedAt: data.updatedAt || Date.now()}, () => done(true, ""))
        else done(false, "本地存储写入失败")
      }
    })
  }
}

function pruneSessions() {
  const now = Date.now()
  const keys = Object.keys(sessions)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (!sessions[k] || now - (sessions[k].ts || 0) > 60000) delete sessions[k]
  }
}

function findMiss(arr, tot) {
  const out = []
  for (let i = 0; i < tot && out.length < 16; i++) if (arr[i] === undefined) out.push(i)
  return out.join(",")
}

function forwardToSync(key, msg) {
  if (Date.now() - routeGuardAt < 1800) return
  routeGuardAt = Date.now()
  setJson(key, {msg, ts: Date.now()}, () => {
    try {
      router.push({uri: "/pages/sync"})
    } catch (e) {}
  })
}

export function initInterconnect() {
  initDeviceProfile()
  try {
    if (!conn) conn = interconnect.instance()
    if (!conn) return
    conn.onopen = null
    conn.onclose = null
    conn.onerror = null
    conn.onmessage = function(ev) {
      const raw = ev && ev.data !== undefined ? ev.data : ev
      let msg = raw
      if (typeof raw === "string") {
        try {
          msg = JSON.parse(raw.replace(/^\uFEFF/, "").replace(/\u0000+$/g, "").trim())
        } catch (e) {
          return
        }
      }
      if (!msg || typeof msg !== "object") return
      state.connected = true
      if (msg.op === "ping") return sendPacket(Object.assign({op: "pong"}, helloFields()))
      if (msg.op === "pong") return
      if (msg.op === "eb_init") return forwardToSync("pending_eb_init", msg)
      if (msg.op === "eb_toc" || msg.op === "eb_ch" || msg.op === "eb_fec" || msg.op === "eb_chk" || msg.op === "eb_done") {
        if (msg.tx) sendPacket({op: "eb_ack", tx: String(msg.tx), k: msg.op === "eb_toc" ? "toc" : String(msg.k || "ch"), c: Number(msg.c) || 0, ok: false, err: "no_sess"})
        return
      }
      if (msg.op === "push" && msg.kind === "feed") {
        const dk = msg.id ? "p:" + String(msg.id) : ""
        if (dk && doneIds.indexOf(dk) >= 0) return sendPacket({op: "ack", id: msg.id || "", ok: true})
        state.itemName = msg.title || "实时资讯"
        saveFeed(msg.data, (ok, errMsg) => {
          if (ok && dk) markDone(dk)
          state.phase = ok ? "success" : "failed"
          state.progress = ok ? 100 : 0
          state.err = ok ? "" : errMsg || "保存失败"
          notify()
          sendPacket({op: "ack", id: msg.id || "", ok})
        })
        return
      }
      if (msg.op === "push" || msg.op === "backup_req") return forwardToSync("pending_ic_msg", msg)
      if (msg.op === "chunk_chk") {
        const tx = String(msg.tx || "")
        if (!tx) return
        if (doneIds.indexOf("tx:" + tx) >= 0) return sendPacket({op: "ack", tx, ok: true})
        const s = sessions[tx]
        if (s && s.committing) return
        const tot = s ? s.tot : Math.max(1, Number(msg.total) || 1)
        sendPacket({op: "chunk_ack", tx, seq: -1, miss: findMiss(s ? s.parts : [], tot)})
        return
      }
      if (msg.op === "chunk") {
        pruneSessions()
        const tx = String(msg.tx || "f")
        if (msg.kind !== "feed" && !sessions[tx]) {
          if (Number(msg.seq) === 0) forwardToSync("pending_ic_msg", msg)
          return
        }
        if (doneIds.indexOf("tx:" + tx) >= 0) {
          sendPacket({op: "chunk_ack", tx, seq: Number(msg.seq) || 0})
          sendPacket({op: "ack", tx, ok: true})
          return
        }
        const seq = Number(msg.seq)
        const tot = Math.max(1, Number(msg.total) || 1)
        if (isNaN(seq) || seq < 0 || seq >= tot) return
        setAwake(true)
        if (!sessions[tx] || sessions[tx].tot !== tot) {
          sessions[tx] = {parts: new Array(tot), recv: 0, tot, title: msg.title || "实时资讯", committing: false, ts: Date.now()}
        }
        const s = sessions[tx]
        if (s.committing) return
        if (msg.title) s.title = String(msg.title)
        s.ts = Date.now()
        if (s.parts[seq] === undefined) {
          s.parts[seq] = String(msg.body || "")
          s.recv++
        }
        state.phase = "syncing"
        state.itemName = s.title || "实时资讯"
        state.progress = Math.min(99, Math.round((s.recv / tot) * 100))
        state.err = ""
        if (s.recv < tot) {
          if (!msg.q) sendPacket({op: "chunk_ack", tx, seq})
          else if (msg.f || seq === tot - 1) sendPacket({op: "chunk_ack", tx, seq, miss: findMiss(s.parts, tot)})
          notify()
          return
        }
        s.committing = true
        const full = s.parts.join("")
        try {
          saveFeed(JSON.parse(full), (ok, errMsg) => {
            if (ok) markDone("tx:" + tx)
            delete sessions[tx]
            setAwake(false)
            state.phase = ok ? "success" : "failed"
            state.progress = ok ? 100 : 0
            state.err = ok ? "" : errMsg || "保存失败"
            notify()
            sendPacket({op: "ack", tx, ok})
          })
        } catch (e) {
          delete sessions[tx]
          setAwake(false)
          state.phase = "failed"
          state.progress = 0
          state.err = "资讯数据解析失败"
          notify()
          sendPacket({op: "ack", tx, ok: false})
        }
      }
    }
  } catch (e) {}
}

export function probeConnection() {
  initInterconnect()
  sendPacket(Object.assign({op: "ping"}, helloFields()))
}

export function requestFeedSync(cb) {
  initInterconnect()
  return sendPacket({op: "pull", kind: "feed"}, cb)
}

export function subscribeSyncState(fn) {
  initInterconnect()
  if (typeof fn !== "function") return function() {}
  listeners.push(fn)
  fn(Object.assign({}, state))
  return function() {
    const i = listeners.indexOf(fn)
    if (i >= 0) listeners.splice(i, 1)
  }
}
