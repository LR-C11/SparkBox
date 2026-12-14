import app from "@system.app"
import brightness from "@system.brightness"
import interconnect from "@system.interconnect"
import router from "@system.router"
import {getDeviceProfile, initDeviceProfile} from "./device"
import {getJson, setJson} from "./storage"
import {mergeSyncedAiConfig, mergeSyncedAiSkills, mergeSyncedAiMemory} from "./ai-store"

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

let conn = null
let preferStrPayload = false
let routeGuardAt = 0
let awakeTimer = null
let activeSend = null
const activeExports = {}
let lastDiagAt = 0
const listeners = []
const sessions = {}
const doneIds = []
const state = {connected: false, phase: "idle", progress: 0, detail: ""}
const linkDiag = {rs: -1, diag: "", rx: 0, txOk: 0, txFail: 0, lastOp: "", lastErr: "", mode: "obj"}

function utf8ToBase64(str) {
  const s = String(str || "")
  const bytes = []
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i)
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const lo = s.charCodeAt(++i)
      cp = 0x10000 + (((cp - 0xd800) << 10) | (lo - 0xdc00))
    }
    if (cp < 0x80) {
      bytes.push(cp)
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      )
    }
  }
  let out = ""
  for (let i = 0; i < bytes.length; i += 3) {
    const a = bytes[i]
    const b = i + 1 < bytes.length ? bytes[i + 1] : 0
    const c = i + 2 < bytes.length ? bytes[i + 2] : 0
    const n = (a << 16) | (b << 8) | c
    out += B64_CHARS[(n >> 18) & 63]
    out += B64_CHARS[(n >> 12) & 63]
    out += i + 1 < bytes.length ? B64_CHARS[(n >> 6) & 63] : "="
    out += i + 2 < bytes.length ? B64_CHARS[n & 63] : "="
  }
  return out
}

function markDone(k) {
  if (!k || doneIds.indexOf(k) >= 0) return
  doneIds.push(k)
  if (doneIds.length > 24) doneIds.shift()
}

export function setAiAwake(on) {
  if (awakeTimer) {
    clearTimeout(awakeTimer)
    awakeTimer = null
  }
  try {
    brightness.setKeepScreenOn({keepScreenOn: !!on})
  } catch (e) {}
  if (on) {
    awakeTimer = setTimeout(() => {
      awakeTimer = null
      try {
        brightness.setKeepScreenOn({keepScreenOn: false})
      } catch (e) {}
    }, 70000)
  }
}

function emitEvent(evObj) {
  for (let i = 0; i < listeners.length; i++) {
    try {
      listeners[i](evObj)
    } catch (e) {}
  }
}

function helloFields() {
  const p = getDeviceProfile()
  let ver = "1.0.32"
  let verCode = 132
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
    cap: "chunk_ack,habit,ebook,ebook_v2,eb_turbo,eb_fec,timetable,backup,fx,passbox,todo,flashcards,marquee,ai",
    model: p && p.info ? p.info.model : "Vela",
    shape: p ? p.shape : "rect",
    width: p ? p.width : 0,
    height: p ? p.height : 0
  }
}

export function formatAiDiag() {
  const parts = [
    `rs=${linkDiag.rs}`,
    `rx=${linkDiag.rx}`,
    `tx=${linkDiag.txOk}/${linkDiag.txFail}`,
    linkDiag.mode
  ]
  if (linkDiag.diag) parts.push(`d=${linkDiag.diag}`)
  if (linkDiag.lastOp) parts.push(`op=${linkDiag.lastOp}`)
  if (linkDiag.lastErr) parts.push(`e=${linkDiag.lastErr.slice(0, 20)}`)
  return parts.join(" ")
}

export function getAiLinkDiag() {
  return Object.assign({}, linkDiag, {summary: formatAiDiag()})
}

function parseIncomingMsg(ev) {
  let cur = ev && ev.data !== undefined ? ev.data : ev
  for (let i = 0; i < 3; i++) {
    if (typeof cur === "string") {
      const s = cur.replace(/^\uFEFF/, "").replace(/\u0000+$/g, "").trim()
      if (!s) return null
      try {
        cur = JSON.parse(s)
        continue
      } catch (e) {
        return null
      }
    }
    if (cur && typeof cur === "object") {
      if (cur.op) return cur
      if (cur.data !== undefined && cur.data !== cur) {
        cur = cur.data
        continue
      }
      return cur
    }
    return null
  }
  return cur && typeof cur === "object" ? cur : null
}

function runAiDiagnosis(cb, force) {
  const done = (val) => {
    if (typeof cb === "function") {
      try {
        cb(val)
      } catch (e) {}
    }
  }
  if (!conn || typeof conn.diagnosis !== "function") {
    done("n/a")
    return
  }
  const now = Date.now()
  if (!force && now - lastDiagAt < 4000) {
    done(linkDiag.diag || "skip")
    return
  }
  lastDiagAt = now
  try {
    conn.diagnosis({
      timeout: 5000,
      success(data) {
        const res = data && typeof data === "object" ? (data.status !== undefined ? data.status : JSON.stringify(data)) : data
        linkDiag.diag = String(res !== undefined && res !== "" ? res : "ok").slice(0, 24)
        if (linkDiag.diag === "ok" || linkDiag.diag === "0") {
          state.connected = true
          linkDiag.rs = 1
        }
        emitEvent({type: "diag", diag: getAiLinkDiag()})
        done(linkDiag.diag)
      },
      fail(data, code) {
        linkDiag.diag = `${code !== undefined ? code : "err"}${data ? ":" + String(data).slice(0, 14) : ""}`
        emitEvent({type: "diag", diag: getAiLinkDiag()})
        done(linkDiag.diag)
      }
    })
  } catch (e) {
    linkDiag.diag = "exc"
    done("exc")
  }
}

function sendPacket(payload, cb) {
  if (!conn || typeof conn.send !== "function") {
    linkDiag.txFail++
    linkDiag.lastErr = "no_conn"
    if (typeof cb === "function") cb(false, "interconnect unavailable")
    return false
  }
  const msg = Object.assign({v: 1, ts: Date.now()}, payload || {})
  const go = (useStr, fb) => {
    try {
      conn.send({
        data: useStr ? JSON.stringify(msg) : msg,
        success() {
          preferStrPayload = useStr
          linkDiag.mode = useStr ? "str" : "obj"
          linkDiag.txOk++
          state.connected = true
          if (typeof cb === "function") cb(true)
        },
        fail(data, code) {
          if (fb) return go(!useStr, false)
          linkDiag.txFail++
          const errStr = `${code !== undefined ? code : ""} ${data || ""}`.trim() || "send_fail"
          linkDiag.lastErr = errStr
          if (typeof cb === "function") cb(false, errStr)
        }
      })
      return true
    } catch (e) {
      if (fb) return go(!useStr, false)
      linkDiag.txFail++
      const errStr = String((e && e.message) || e || "send_exc")
      linkDiag.lastErr = errStr
      if (typeof cb === "function") cb(false, errStr)
      return false
    }
  }
  return go(preferStrPayload, true)
}

function findMiss(arr, tot) {
  const out = []
  for (let i = 0; i < tot && out.length < 16; i++) if (arr[i] === undefined) out.push(i)
  return out.join(",")
}

function pruneSessions() {
  const now = Date.now()
  const keys = Object.keys(sessions)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (!sessions[k] || now - (sessions[k].ts || 0) > 60000) delete sessions[k]
  }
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

function handleAiPayload(kind, data, done) {
  if (kind === "ai_cfg") {
    mergeSyncedAiConfig(data, (ok, cfg) => {
      if (ok) emitEvent({type: "ai_cfg", config: cfg})
      done(!!ok)
    })
    return
  }
  if (kind === "ai_skills") {
    mergeSyncedAiSkills(data, (ok, skStore) => {
      if (ok) emitEvent({type: "ai_skills", skills: skStore})
      done(!!ok)
    })
    return
  }
  if (kind === "ai_memory") {
    mergeSyncedAiMemory(data, (ok, memList) => {
      if (ok) emitEvent({type: "ai_memory", memory: memList})
      done(!!ok)
    })
    return
  }
  if (kind === "ai_reply") {
    if (!data || typeof data !== "object") return done(false)
    if (activeSend && (!data.id || String(data.id) === activeSend.reqId)) {
      finishActiveSend(true)
    }
    setAiAwake(false)
    emitEvent({type: "ai_reply", reply: data})
    done(true)
    return
  }
  done(false)
}

function clearActiveSendTimer() {
  if (activeSend && activeSend.timer) {
    clearTimeout(activeSend.timer)
    activeSend.timer = null
  }
}

function finishActiveSend(ok, err) {
  const job = activeSend
  if (!job) return
  clearActiveSendTimer()
  activeSend = null
  if (!ok) setAiAwake(false)
  if (typeof job.cb === "function") {
    try {
      job.cb(!!ok, err || "")
    } catch (e) {}
  }
}

function handleAiReqAck(reqId, seq) {
  const job = activeSend
  if (!job || job.reqId !== reqId) return
  if (seq >= 0 && seq !== job.idx) return
  clearActiveSendTimer()
  job.retries = 0
  job.idx++
  if (job.idx >= job.chunks.length) {
    finishActiveSend(true)
    return
  }
  emitEvent({
    type: "ai_status",
    id: reqId,
    status: "sending",
    detail: `正在发送请求 ${job.idx + 1}/${job.chunks.length}...`
  })
  sendCurrentAiChunk()
}

function sendCurrentAiChunk() {
  const job = activeSend
  if (!job) return
  if (job.idx >= job.chunks.length) {
    finishActiveSend(true)
    return
  }
  const seq = job.idx
  const tot = job.chunks.length
  clearActiveSendTimer()
  // Pure flat ASCII Base64 chunk: zero embedded quotes/brackets/UTF-8 so Vela C++ serializer can never corrupt it
  sendPacket({op: "ai_req", id: job.reqId, seq, tot, enc: "b64", b: job.chunks[seq]}, (ok, err) => {
    if (activeSend !== job || job.idx !== seq) return
    if (!ok) {
      if (job.retries < 3) {
        job.retries++
        preferStrPayload = !preferStrPayload
        job.timer = setTimeout(() => {
          if (activeSend === job) sendCurrentAiChunk()
        }, 400)
      } else {
        finishActiveSend(false, err || "BLE 发送失败")
      }
      return
    }
    // Wait for plugin ai_req_ack (or ai_status on final chunk), waking Vela link & alternating payload encoding
    job.timer = setTimeout(() => {
      if (activeSend !== job || job.idx !== seq) return
      if (job.retries < 4) {
        job.retries++
        if (job.retries === 1) runAiDiagnosis(null, true)
        if (job.retries >= 2) preferStrPayload = !preferStrPayload
        emitEvent({
          type: "ai_status",
          id: job.reqId,
          status: "sending",
          detail: `重传请求分片 ${seq + 1}/${tot} (${job.retries}/4)...`
        })
        sendCurrentAiChunk()
      } else {
        finishActiveSend(false, `插件未应答 [${formatAiDiag()}]`)
      }
    }, 2400)
  })
}

export function cancelAiSend() {
  clearActiveSendTimer()
  activeSend = null
  setAiAwake(false)
}

function startB64Export(slot, op, eid, obj) {
  const prev = activeExports[slot]
  if (prev && prev.timer) clearTimeout(prev.timer)
  const b64 = utf8ToBase64(JSON.stringify(obj))
  const chunks = []
  for (let i = 0; i < b64.length; i += 120) chunks.push(b64.slice(i, i + 120))
  if (!chunks.length) chunks.push("")
  const job = {id: eid, chunks, idx: 0, timer: null, sendNext: null}
  activeExports[slot] = job
  const sendNext = () => {
    if (activeExports[slot] !== job) return
    if (job.idx >= job.chunks.length) {
      delete activeExports[slot]
      return
    }
    const seq = job.idx
    sendPacket({op, id: eid, seq, tot: job.chunks.length, b: job.chunks[seq]}, () => {
      if (activeExports[slot] !== job || job.idx !== seq) return
      job.timer = setTimeout(() => {
        if (activeExports[slot] !== job || job.idx !== seq) return
        job.idx++
        sendNext()
      }, 150)
    })
  }
  job.sendNext = sendNext
  sendNext()
}

function handleB64ExportAck(slot, msg) {
  const job = activeExports[slot]
  if (!job || String(msg.id || "") !== job.id) return
  if (job.timer) {
    clearTimeout(job.timer)
    job.timer = null
  }
  if (Number(msg.seq) === job.idx) {
    job.idx++
    if (job.idx >= job.chunks.length) delete activeExports[slot]
    else if (typeof job.sendNext === "function") job.sendNext()
  }
}

function exportAiConfigToPlugin(reqId) {
  getJson("ai_config", null, (cfg) => {
    const provs = cfg && Array.isArray(cfg.providers) ? cfg.providers.slice(0, 5) : []
    startB64Export("cfg", "ai_cfg_export", String(reqId || "cfg_" + (Date.now() % 1000000)), {
      activeId: (cfg && cfg.activeId) || (provs[0] && provs[0].id) || "",
      providers: provs,
      systemPrompt: (cfg && cfg.systemPrompt) || ""
    })
  })
}

function exportAiMemoryToPlugin(reqId) {
  getJson("ai_memory", [], (raw) => {
    const items = Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x.trim()).slice(0, 24) : []
    startB64Export("mem", "ai_mem_export", String(reqId || "mem_" + (Date.now() % 1000000)), {items, ts: Date.now()})
  })
}

export function initAiInterconnect() {
  initDeviceProfile()
  try {
    if (!conn) conn = interconnect.instance()
    if (!conn) return
    conn.onopen = function() {
      state.connected = true
      linkDiag.rs = 1
      emitEvent({type: "conn", connected: true})
    }
    conn.onclose = function() {
      state.connected = false
      linkDiag.rs = 2
      emitEvent({type: "conn", connected: false})
    }
    conn.onerror = function(err) {
      const msg = err && typeof err === "object" ? `${err.code !== undefined ? err.code : ""} ${err.data || err.message || ""}`.trim() : String(err || "err")
      linkDiag.lastErr = msg || "conn_err"
      emitEvent({type: "diag", diag: getAiLinkDiag()})
    }
    conn.onmessage = function(ev) {
      const msg = parseIncomingMsg(ev)
      if (!msg || typeof msg !== "object") return
      state.connected = true
      linkDiag.rx++
      linkDiag.lastOp = String(msg.op || "")
      if (msg.op === "ping") return sendPacket(Object.assign({op: "pong"}, helloFields()))
      if (msg.op === "pong") {
        emitEvent({type: "conn", connected: true})
        return
      }
      if (msg.op === "ai_cfg_pull") {
        exportAiConfigToPlugin(msg.id)
        return
      }
      if (msg.op === "ai_mem_pull") {
        exportAiMemoryToPlugin(msg.id)
        return
      }
      if (msg.op === "ai_cfg_ack") {
        handleB64ExportAck("cfg", msg)
        return
      }
      if (msg.op === "ai_mem_ack") {
        handleB64ExportAck("mem", msg)
        return
      }
      if (msg.op === "ai_req_ack") {
        handleAiReqAck(String(msg.id || ""), Number(msg.seq))
        return
      }
      if (msg.op === "ai_status") {
        const sid = String(msg.id || "")
        if (activeSend && (!sid || sid === activeSend.reqId)) {
          finishActiveSend(true)
        }
        emitEvent({
          type: "ai_status",
          id: sid,
          status: String(msg.status || "thinking"),
          detail: String(msg.detail || "插件正在思考..."),
          tk: String(msg.tk || ""),
          tr: String(msg.tr || "")
        })
        return
      }
      if (msg.op === "eb_init") return forwardToSync("pending_eb_init", msg)
      if (msg.op === "eb_toc" || msg.op === "eb_ch" || msg.op === "eb_fec" || msg.op === "eb_chk" || msg.op === "eb_done") {
        if (msg.tx) sendPacket({op: "eb_ack", tx: String(msg.tx), k: msg.op === "eb_toc" ? "toc" : String(msg.k || "ch"), c: Number(msg.c) || 0, ok: false, err: "no_sess"})
        return
      }
      if (msg.op === "push" && (msg.kind === "ai_cfg" || msg.kind === "ai_reply" || msg.kind === "ai_skills" || msg.kind === "ai_memory")) {
        const dk = msg.id ? "p:" + String(msg.id) : ""
        if (dk && doneIds.indexOf(dk) >= 0) return sendPacket({op: "ack", id: msg.id || "", ok: true})
        handleAiPayload(msg.kind, msg.data, (ok) => {
          if (ok && dk) markDone(dk)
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
        const tx = String(msg.tx || "ai")
        const kind = String(msg.kind || "")
        if (kind !== "ai_cfg" && kind !== "ai_reply" && kind !== "ai_skills" && kind !== "ai_memory" && !sessions[tx]) {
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
        setAiAwake(true)
        if (!sessions[tx] || sessions[tx].tot !== tot) {
          sessions[tx] = {kind: kind || "ai_reply", parts: new Array(tot), recv: 0, tot, committing: false, ts: Date.now()}
        }
        const s = sessions[tx]
        if (s.committing) return
        s.ts = Date.now()
        if (s.parts[seq] === undefined) {
          s.parts[seq] = String(msg.body || "")
          s.recv++
        }
        const pct = Math.min(99, Math.round((s.recv / tot) * 100))
        if (s.kind === "ai_reply") {
          emitEvent({type: "ai_progress", progress: pct, detail: "正在接收回复 " + pct + "%..."})
        }
        if (s.recv < tot) {
          if (!msg.q) sendPacket({op: "chunk_ack", tx, seq})
          else if (msg.f || seq === tot - 1) sendPacket({op: "chunk_ack", tx, seq, miss: findMiss(s.parts, tot)})
          return
        }
        s.committing = true
        const full = s.parts.join("")
        try {
          handleAiPayload(s.kind, JSON.parse(full), (ok) => {
            if (ok) markDone("tx:" + tx)
            delete sessions[tx]
            setAiAwake(false)
            sendPacket({op: "ack", tx, ok})
          })
        } catch (e) {
          delete sessions[tx]
          setAiAwake(false)
          emitEvent({type: "ai_reply", reply: {ok: false, error: "AI 回复解析失败"}})
          sendPacket({op: "ack", tx, ok: false})
        }
      }
    }
    if (typeof conn.getReadyState === "function") {
      try {
        conn.getReadyState({
          success(data) {
            const raw = data && typeof data === "object" ? (data.status !== undefined ? data.status : data.readyState) : data
            const rsNum = Number(raw)
            if (!isNaN(rsNum)) linkDiag.rs = rsNum
            if (rsNum === 1) {
              state.connected = true
            } else {
              runAiDiagnosis()
            }
          },
          fail() {
            runAiDiagnosis()
          }
        })
      } catch (e) {}
    } else {
      runAiDiagnosis()
    }
  } catch (e) {}
}

export function runAiLinkTest(cb) {
  initAiInterconnect()
  const done = () => {
    if (typeof cb === "function") cb(getAiLinkDiag())
  }
  runAiDiagnosis(() => {
    sendPacket(Object.assign({op: "ping"}, helloFields()), () => {
      setTimeout(done, 600)
    })
  }, true)
}

export function probeAiConnection() {
  initAiInterconnect()
  sendPacket(Object.assign({op: "ping"}, helloFields()))
}

export function requestAiConfigSync(cb) {
  initAiInterconnect()
  return sendPacket({op: "pull", kind: "ai_cfg"}, cb)
}

export function sendAiChatRequest(reqObj, cb) {
  initAiInterconnect()
  cancelAiSend()
  setAiAwake(true)
  const reqId = String((reqObj && reqObj.id) || "ai_" + (Date.now() % 1000000))
  const b64 = utf8ToBase64(JSON.stringify(reqObj || {}))
  const chunks = []
  for (let i = 0; i < b64.length; i += 120) {
    chunks.push(b64.slice(i, i + 120))
  }
  if (!chunks.length) chunks.push("")
  activeSend = {reqId, chunks, idx: 0, retries: 0, timer: null, cb}
  if (chunks.length > 1) {
    emitEvent({type: "ai_status", id: reqId, status: "sending", detail: `正在发送请求 1/${chunks.length}...`})
  }
  sendCurrentAiChunk()
}

export function subscribeAiEvents(fn) {
  initAiInterconnect()
  if (typeof fn !== "function") return function() {}
  listeners.push(fn)
  return function() {
    const i = listeners.indexOf(fn)
    if (i >= 0) listeners.splice(i, 1)
  }
}
