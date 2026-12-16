import app from "@system.app"
import brightness from "@system.brightness"
import interconnect from "@system.interconnect"
import router from "@system.router"
import {getDeviceProfile, initDeviceProfile} from "./device"
import {getJson, setJson} from "./storage"
import {mergeSyncedAiConfig, mergeSyncedAiSkills, mergeSyncedAiMemory} from "./ai-store"

const B64 = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
let conn = null, preferStr = false, routeGuardAt = 0, awakeTimer = null, activeSend = null, lastDiagAt = 0
const activeExports = {}, listeners = [], sessions = {}, doneIds = []
const state = {connected: false}
const linkDiag = {rs: -1, diag: "", rx: 0, txOk: 0, txFail: 0, lastOp: "", lastErr: "", mode: "obj"}
const noop = () => {}

function utf8ToBase64(str) {
  const s = String(str || ""), b = []
  for (let i = 0; i < s.length; i++) {
    let c = s.charCodeAt(i)
    if (c >= 0xd800 && c <= 0xdbff && i + 1 < s.length) c = 0x10000 + (((c - 0xd800) << 10) | (s.charCodeAt(++i) - 0xdc00))
    if (c < 128) b.push(c)
    else if (c < 2048) b.push(192 | (c >> 6), 128 | (c & 63))
    else if (c < 65536) b.push(224 | (c >> 12), 128 | ((c >> 6) & 63), 128 | (c & 63))
    else b.push(240 | (c >> 18), 128 | ((c >> 12) & 63), 128 | ((c >> 6) & 63), 128 | (c & 63))
  }
  let out = ""
  for (let i = 0; i < b.length; i += 3) {
    const n = (b[i] << 16) | ((b[i + 1] || 0) << 8) | (b[i + 2] || 0)
    out += B64[(n >> 18) & 63] + B64[(n >> 12) & 63] + (i + 1 < b.length ? B64[(n >> 6) & 63] : "=") + (i + 2 < b.length ? B64[n & 63] : "=")
  }
  return out
}

function b64Chunks(obj) {
  const b64 = utf8ToBase64(JSON.stringify(obj || {})), out = []
  for (let i = 0; i < b64.length; i += 120) out.push(b64.slice(i, i + 120))
  return out.length ? out : [""]
}
function isAiKind(k) { return k === "ai_cfg" || k === "ai_reply" || k === "ai_skills" || k === "ai_memory" }
function markDone(k) { if (k && doneIds.indexOf(k) < 0) { doneIds.push(k); if (doneIds.length > 24) doneIds.shift() } }

export function setAiAwake(on) {
  if (awakeTimer) { clearTimeout(awakeTimer); awakeTimer = null }
  try { brightness.setKeepScreenOn({keepScreenOn: !!on, success: noop, fail: noop}) } catch (e) {}
  if (on) awakeTimer = setTimeout(() => { awakeTimer = null; setAiAwake(false) }, 90000)
}

function emitEvent(ev) { for (let i = 0; i < listeners.length; i++) try { listeners[i](ev) } catch (e) {} }

function helloFields() {
  const p = getDeviceProfile()
  let ver = "1.0.46", verCode = 146
  try { const i = app && app.getInfo && app.getInfo(); if (i) { ver = String(i.versionName || ver); verCode = Number(i.versionCode) || verCode } } catch (e) {}
  return {app: "SparkBox", ver, verCode, cap: "chunk_ack,habit,ebook,ebook_v2,eb_turbo,eb_fec,timetable,backup,fx,passbox,todo,flashcards,marquee,ai,ai_agent", model: p && p.info ? p.info.model : "Vela", shape: p ? p.shape : "rect", width: p ? p.width : 0, height: p ? p.height : 0}
}

export function formatAiDiag() {
  const d = linkDiag
  return `rs=${d.rs} rx=${d.rx} tx=${d.txOk}/${d.txFail} ${d.mode}` + (d.diag ? ` d=${d.diag}` : "") + (d.lastOp ? ` op=${d.lastOp}` : "") + (d.lastErr ? ` e=${d.lastErr.slice(0, 18)}` : "")
}
export function getAiLinkDiag() { return Object.assign({}, linkDiag, {summary: formatAiDiag()}) }

function parseMsg(ev) {
  let c = ev && ev.data !== undefined ? ev.data : ev
  for (let i = 0; i < 3; i++) {
    if (typeof c === "string") {
      const s = c.replace(/^\uFEFF|\u0000+$/g, "").trim()
      if (!s) return null
      try { c = JSON.parse(s); continue } catch (e) { return null }
    }
    if (c && typeof c === "object") { if (c.op || c.data === undefined || c.data === c) return c; c = c.data; continue }
    return null
  }
  return c && typeof c === "object" ? c : null
}

function runAiDiagnosis(cb, force) {
  const fin = (v) => cb && cb(v)
  if (!conn || !conn.diagnosis) return fin("n/a")
  const now = Date.now()
  if (!force && now - lastDiagAt < 4000) return fin(linkDiag.diag || "skip")
  lastDiagAt = now
  try {
    conn.diagnosis({
      timeout: 5000,
      success(d) {
        const r = d && typeof d === "object" ? (d.status !== undefined ? d.status : JSON.stringify(d)) : d
        linkDiag.diag = String(r !== undefined && r !== "" ? r : "ok").slice(0, 20)
        if (linkDiag.diag === "ok" || linkDiag.diag === "0") { state.connected = true; linkDiag.rs = 1 }
        emitEvent({type: "diag", diag: getAiLinkDiag()}); fin(linkDiag.diag)
      },
      fail(d, c) { linkDiag.diag = `${c !== undefined ? c : "err"}${d ? ":" + String(d).slice(0, 12) : ""}`; emitEvent({type: "diag", diag: getAiLinkDiag()}); fin(linkDiag.diag) }
    })
  } catch (e) { fin("exc") }
}

function sendPacket(payload, cb) {
  if (!conn || !conn.send) { linkDiag.txFail++; linkDiag.lastErr = "no_conn"; cb && cb(false, "no_conn"); return false }
  const msg = Object.assign({v: 1, ts: Date.now()}, payload || {})
  const go = (useStr, fb) => {
    const onErr = (e) => {
      if (fb) return go(!useStr, false)
      linkDiag.txFail++; linkDiag.lastErr = String(e || "send_fail").slice(0, 24); cb && cb(false, linkDiag.lastErr)
    }
    try {
      conn.send({
        data: useStr ? JSON.stringify(msg) : msg,
        success() { preferStr = useStr; linkDiag.mode = useStr ? "str" : "obj"; linkDiag.txOk++; state.connected = true; cb && cb(true) },
        fail(d, c) { onErr(`${c !== undefined ? c : ""} ${d || ""}`.trim()) }
      })
      return true
    } catch (e) { onErr(e && e.message); return false }
  }
  return go(preferStr, true)
}

function findMiss(arr, tot) { const out = []; for (let i = 0; i < tot && out.length < 16; i++) if (arr[i] === undefined) out.push(i); return out.join(",") }

function forwardToSync(key, msg) {
  if (Date.now() - routeGuardAt < 1800) return
  routeGuardAt = Date.now()
  setJson(key, {msg, ts: Date.now()}, () => { try { router.push({uri: "/pages/sync"}) } catch (e) {} })
}

function handleAiPayload(kind, data, done) {
  if (kind === "ai_cfg") return mergeSyncedAiConfig(data, (ok, config) => { if (ok) emitEvent({type: "ai_cfg", config}); done(!!ok) })
  if (kind === "ai_skills") return mergeSyncedAiSkills(data, (ok, skills) => { if (ok) emitEvent({type: "ai_skills", skills}); done(!!ok) })
  if (kind === "ai_memory") return mergeSyncedAiMemory(data, (ok, memory) => { if (ok) emitEvent({type: "ai_memory", memory}); done(!!ok) })
  if (kind === "ai_reply") {
    if (!data || typeof data !== "object") return done(false)
    if (activeSend && (!data.id || String(data.id) === activeSend.reqId)) finishSend(true)
    setAiAwake(false); emitEvent({type: "ai_reply", reply: data}); return done(true)
  }
  done(false)
}

function clearSendTimer() { if (activeSend && activeSend.timer) { clearTimeout(activeSend.timer); activeSend.timer = null } }
function finishSend(ok, err) {
  const job = activeSend
  if (!job) return
  clearSendTimer(); activeSend = null
  if (!ok) setAiAwake(false)
  job.cb && job.cb(!!ok, err || "")
}

function sendNextChunk() {
  const job = activeSend
  if (!job) return
  if (job.idx >= job.chunks.length) return finishSend(true)
  const seq = job.idx, tot = job.chunks.length
  clearSendTimer()
  sendPacket({op: "ai_req", id: job.reqId, seq, tot, enc: "b64", b: job.chunks[seq]}, (ok, err) => {
    if (activeSend !== job || job.idx !== seq) return
    if (!ok) {
      if (job.retries < 3) { job.retries++; preferStr = !preferStr; job.timer = setTimeout(() => { if (activeSend === job) sendNextChunk() }, 400) }
      else finishSend(false, err || "发送失败")
      return
    }
    job.timer = setTimeout(() => {
      if (activeSend !== job || job.idx !== seq) return
      if (job.retries < 4) {
        job.retries++
        if (job.retries === 1) runAiDiagnosis(null, true)
        if (job.retries >= 2) preferStr = !preferStr
        emitEvent({type: "ai_status", id: job.reqId, status: "sending", detail: `重传 ${seq + 1}/${tot}...`})
        sendNextChunk()
      } else finishSend(false, `无应答[${formatAiDiag()}]`)
    }, 2400)
  })
}

export function cancelAiSend() { clearSendTimer(); activeSend = null; setAiAwake(false) }

function startB64Export(slot, op, eid, obj) {
  if (activeExports[slot] && activeExports[slot].timer) clearTimeout(activeExports[slot].timer)
  const chunks = b64Chunks(obj), job = {id: eid, chunks, idx: 0, timer: null}
  activeExports[slot] = job
  job.next = () => {
    if (activeExports[slot] !== job) return
    if (job.idx >= chunks.length) return delete activeExports[slot]
    const seq = job.idx
    sendPacket({op, id: eid, seq, tot: chunks.length, b: chunks[seq]}, () => {
      if (activeExports[slot] !== job || job.idx !== seq) return
      job.timer = setTimeout(() => { if (activeExports[slot] === job && job.idx === seq) { job.idx++; job.next() } }, 150)
    })
  }
  job.next()
}

function ackExport(slot, msg) {
  const j = activeExports[slot]
  if (!j || String(msg.id || "") !== j.id) return
  if (j.timer) { clearTimeout(j.timer); j.timer = null }
  if (Number(msg.seq) === j.idx) { if (++j.idx >= j.chunks.length) delete activeExports[slot]; else j.next() }
}

export function initAiInterconnect() {
  initDeviceProfile()
  try {
    if (!conn) conn = interconnect.instance()
    if (!conn) return
    conn.onopen = () => { state.connected = true; linkDiag.rs = 1; emitEvent({type: "conn", connected: true}) }
    conn.onclose = () => { state.connected = false; linkDiag.rs = 2; emitEvent({type: "conn", connected: false}) }
    conn.onerror = (err) => { linkDiag.lastErr = err && typeof err === "object" ? `${err.code !== undefined ? err.code : ""} ${err.data || err.message || ""}`.trim() : String(err || "err"); emitEvent({type: "diag", diag: getAiLinkDiag()}) }
    conn.onmessage = (ev) => {
      const msg = parseMsg(ev)
      if (!msg || typeof msg !== "object") return
      state.connected = true; linkDiag.rx++; linkDiag.lastOp = String(msg.op || "")
      const op = msg.op
      if (op === "ping") return sendPacket(Object.assign({op: "pong"}, helloFields()))
      if (op === "pong") return emitEvent({type: "conn", connected: true})
      if (op === "ai_cfg_pull") return getJson("ai_config", null, (cfg) => { const ps = cfg && Array.isArray(cfg.providers) ? cfg.providers.slice(0, 5) : []; startB64Export("cfg", "ai_cfg_export", String(msg.id || "c" + (Date.now() % 1e6)), {activeId: (cfg && cfg.activeId) || (ps[0] && ps[0].id) || "", providers: ps, systemPrompt: (cfg && cfg.systemPrompt) || ""}) })
      if (op === "ai_mem_pull") return getJson("ai_memory", [], (raw) => { const it = []; if (Array.isArray(raw)) for (let i = 0; i < raw.length && it.length < 24; i++) if (typeof raw[i] === "string" && raw[i].trim()) it.push(raw[i]); startB64Export("mem", "ai_mem_export", String(msg.id || "m" + (Date.now() % 1e6)), {items: it, ts: Date.now()}) })
      if (op === "ai_cfg_ack") return ackExport("cfg", msg)
      if (op === "ai_mem_ack") return ackExport("mem", msg)
      if (op === "ai_req_ack") {
        const job = activeSend, seq = Number(msg.seq)
        if (!job || job.reqId !== String(msg.id || "") || (seq >= 0 && seq !== job.idx)) return
        clearSendTimer(); job.retries = 0
        if (++job.idx >= job.chunks.length) return finishSend(true)
        emitEvent({type: "ai_status", id: job.reqId, status: "sending", detail: `发送请求 ${job.idx + 1}/${job.chunks.length}...`})
        return sendNextChunk()
      }
      if (op === "ai_status") {
        const sid = String(msg.id || "")
        if (activeSend && (!sid || sid === activeSend.reqId)) finishSend(true)
        return emitEvent({type: "ai_status", id: sid, status: String(msg.status || "thinking"), detail: String(msg.detail || "Agent 思考中..."), tk: String(msg.tk || ""), tr: String(msg.tr || "")})
      }
      if (op === "eb_init") return forwardToSync("pending_eb_init", msg)
      if (op === "push" && isAiKind(msg.kind)) {
        const dk = msg.id ? "p:" + String(msg.id) : ""
        if (dk && doneIds.indexOf(dk) >= 0) return sendPacket({op: "ack", id: msg.id || "", ok: true})
        return handleAiPayload(msg.kind, msg.data, (ok) => { if (ok && dk) markDone(dk); sendPacket({op: "ack", id: msg.id || "", ok}) })
      }
      if (op === "push" || op === "backup_req") return forwardToSync("pending_ic_msg", msg)
      if (op === "chunk_chk") {
        const tx = String(msg.tx || "")
        if (!tx) return
        if (doneIds.indexOf("tx:" + tx) >= 0) return sendPacket({op: "ack", tx, ok: true})
        const s = sessions[tx]
        if (s && s.committing) return
        return sendPacket({op: "chunk_ack", tx, seq: -1, miss: findMiss(s ? s.parts : [], s ? s.tot : Math.max(1, Number(msg.total) || 1))})
      }
      if (op === "chunk") {
        const now = Date.now(), tx = String(msg.tx || "ai"), kind = String(msg.kind || ""), sks = Object.keys(sessions)
        for (let i = 0; i < sks.length; i++) if (!sessions[sks[i]] || now - (sessions[sks[i]].ts || 0) > 60000) delete sessions[sks[i]]
        if (!isAiKind(kind) && !sessions[tx]) { if (Number(msg.seq) === 0) forwardToSync("pending_ic_msg", msg); return }
        if (doneIds.indexOf("tx:" + tx) >= 0) { sendPacket({op: "chunk_ack", tx, seq: Number(msg.seq) || 0}); return sendPacket({op: "ack", tx, ok: true}) }
        const seq = Number(msg.seq), tot = Math.max(1, Number(msg.total) || 1)
        if (isNaN(seq) || seq < 0 || seq >= tot) return
        setAiAwake(true)
        if (!sessions[tx] || sessions[tx].tot !== tot) sessions[tx] = {kind: kind || "ai_reply", parts: new Array(tot), recv: 0, tot, committing: false, ts: now}
        const s = sessions[tx]
        if (s.committing) return
        s.ts = now
        if (s.parts[seq] === undefined) { s.parts[seq] = String(msg.body || ""); s.recv++ }
        if (s.kind === "ai_reply") emitEvent({type: "ai_progress", progress: Math.min(99, Math.round((s.recv / tot) * 100)), detail: "接收回复 " + Math.min(99, Math.round((s.recv / tot) * 100)) + "%..."})
        if (s.recv < tot) {
          if (!msg.q) sendPacket({op: "chunk_ack", tx, seq})
          else if (msg.f || seq === tot - 1) sendPacket({op: "chunk_ack", tx, seq, miss: findMiss(s.parts, tot)})
          return
        }
        s.committing = true
        try {
          handleAiPayload(s.kind, JSON.parse(s.parts.join("")), (ok) => { if (ok) markDone("tx:" + tx); delete sessions[tx]; setAiAwake(false); sendPacket({op: "ack", tx, ok}) })
        } catch (e) {
          delete sessions[tx]; setAiAwake(false); emitEvent({type: "ai_reply", reply: {ok: false, error: "AI 回复解析失败"}}); sendPacket({op: "ack", tx, ok: false})
        }
      }
    }
    if (typeof conn.getReadyState === "function") {
      try { conn.getReadyState({success(d) { const n = Number(d && typeof d === "object" ? (d.status !== undefined ? d.status : d.readyState) : d); if (!isNaN(n)) linkDiag.rs = n; if (n === 1) state.connected = true; else runAiDiagnosis() }, fail: () => runAiDiagnosis()}) } catch (e) {}
    } else runAiDiagnosis()
  } catch (e) {}
}

export function runAiLinkTest(cb) { initAiInterconnect(); runAiDiagnosis(() => sendPacket(Object.assign({op: "ping"}, helloFields()), () => setTimeout(() => cb && cb(getAiLinkDiag()), 600)), true) }
export function probeAiConnection() { initAiInterconnect(); sendPacket(Object.assign({op: "ping"}, helloFields())) }
export function requestAiConfigSync(cb) { initAiInterconnect(); return sendPacket({op: "pull", kind: "ai_cfg"}, cb) }

export function sendAiChatRequest(reqObj, cb) {
  initAiInterconnect(); cancelAiSend(); setAiAwake(true)
  const reqId = String((reqObj && reqObj.id) || "ai_" + (Date.now() % 1e6)), chunks = b64Chunks(reqObj)
  activeSend = {reqId, chunks, idx: 0, retries: 0, timer: null, cb}
  if (chunks.length > 1) emitEvent({type: "ai_status", id: reqId, status: "sending", detail: `发送请求 1/${chunks.length}...`})
  sendNextChunk()
}

export function subscribeAiEvents(fn) {
  initAiInterconnect()
  if (typeof fn !== "function") return noop
  listeners.push(fn)
  return () => { const i = listeners.indexOf(fn); if (i >= 0) listeners.splice(i, 1) }
}
