import app from "@system.app"
import brightness from "@system.brightness"
import interconnect from "@system.interconnect"
import router from "@system.router"
import {getDeviceProfile, initDeviceProfile} from "./device"
import {getJson, setJson} from "./storage"
import {saveAlbumPhotoFromBase64} from "./album-store"
import {loadMapMeta, saveMapMeta, saveMapTileFromBase64, saveMapPackMeta, saveMapPin, saveMapTrack} from "./map-sync-store"

let ebookHandler = null
let mapSyncListener = null
let ebookRouteAt = 0
let backupSending = false
let backupTimer = null

export function setMapSyncListener(fn) {
  mapSyncListener = typeof fn === "function" ? fn : null
}

export function registerEbookHandler(fn) {
  ebookHandler = typeof fn === "function" ? fn : null
}

export function dispatchEbookMsg(msg) {
  if (ebookHandler && msg && typeof msg === "object") {
    ebookHandler(msg, {
      sendPacket,
      setAwake: setSyncScreenAwake,
      setUi: setSyncUi,
      onSummary(summary) {
        syncState.lastSyncAt = Date.now()
        syncState.lastSummary = summary
      }
    })
  }
}

export function dispatchPendingMsg(msg) {
  if (msg && typeof msg === "object") {
    handleIncomingRaw(msg)
  }
}

export function cancelAwakeTimer() {
  if (awakeTimer) {
    clearTimeout(awakeTimer)
    awakeTimer = null
  }
  if (backupTimer) {
    clearTimeout(backupTimer)
    backupTimer = null
    backupSending = false
  }
}

function utf8JsonChunk(str, maxBytes) {
  const s = String(str || "")
  const out = []
  let i = 0
  while (i < s.length) {
    let bytes = 0
    let start = i
    while (i < s.length) {
      const cp = s.charCodeAt(i)
      let step = 1
      let bLen = 1
      if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
        step = 2
        bLen = 4
      } else if (cp === 34 || cp === 92 || cp === 10 || cp === 13 || cp === 9) {
        bLen = 2
      } else if (cp < 0x20) {
        bLen = 6
      } else if (cp >= 0x800) {
        bLen = 3
      } else if (cp >= 0x80) {
        bLen = 2
      }
      if (bytes > 0 && bytes + bLen > maxBytes) break
      bytes += bLen
      i += step
    }
    out.push(s.slice(start, i))
  }
  return out.length ? out : [""]
}

function trimUtf8Bytes(str, maxBytes) {
  const s = String(str || "")
  let bytes = 0
  let i = 0
  while (i < s.length) {
    const cp = s.charCodeAt(i)
    let step = 1
    let bLen = cp < 0x80 ? 1 : cp < 0x800 ? 2 : 3
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      step = 2
      bLen = 4
    }
    if (bytes + bLen > maxBytes) break
    bytes += bLen
    i += step
  }
  return s.slice(0, i)
}

function findMissingSeqs(store, tot, isArr) {
  const miss = []
  for (let i = 0; i < tot && miss.length < 16; i++) {
    if (isArr ? store[i] === undefined : !store[i]) miss.push(i)
  }
  return miss
}

/**
 * SuperBox <-> AstroBox Interconnect Protocol Manager
 * Multi-VM safe for Xiaomi Vela (every page runs in an isolated QuickJS VM):
 *  - Auto-initializes interconnect.instance() lazily on every page VM
 *  - Rebinds native callbacks on page onShow() via initInterconnect(true)
 *  - Bidirectional ping/hello <-> pong handshake with chunk_ack flow control
 *  - Deduplicates packets by id/tx, prunes stale chunk sessions, splits live_feed into compact KV keys
 */
const PROTO_VERSION = 1
const CHUNK_SESSION_TTL_MS = 90000
const LINK_META_KEY = "sync_link_meta"
const LIVE_META_KEY = "sync_live_meta"
const LINK_CACHE_TTL_MS = 30 * 60 * 1000
const LIVE_CACHE_TTL_MS = 18000
const RX_GRACE_MS = 10000
const PING_THROTTLE_MS = 1500
const META_WRITE_THROTTLE_MS = 5000

let conn = null
let initialized = false
let hydratedMeta = false
let lastRxAt = 0
let lastPingAt = 0
let lastMetaWriteAt = 0
let lastLiveWriteAt = 0
let lastLivePhase = ""
let lastPersistedConn = null
let lastDiagnosisAt = 0
let preferStrPayload = false
const BACKUP_KEYS = [
  "totp_accounts",
  "notes",
  "timetable",
  "habits",
  "targets",
  "saved_codes",
  "todos",
  "passbox",
  "custom_flashcards",
  "marquee_custom",
  "ai_config",
  "ai_skills",
  "settings"
]

const listeners = []
const chunkSessions = {}
const processedIds = []
const inFlightIds = Object.create(null)
let awakeTimer = null

function setSyncScreenAwake(on) {
  if (awakeTimer) {
    clearTimeout(awakeTimer)
    awakeTimer = null
  }
  try {
    brightness.setKeepScreenOn({keepScreenOn: !!on})
  } catch (e) {
    // ignore on platforms without brightness
  }
  if (on) {
    awakeTimer = setTimeout(() => {
      awakeTimer = null
      try {
        brightness.setKeepScreenOn({keepScreenOn: false})
      } catch (e) {
        // ignore
      }
    }, 45000)
  }
}

const syncState = {
  connected: false,
  phase: "waiting_conn", // waiting_conn | waiting_file | syncing | success | failed
  label: "等待客户端连接",
  subLabel: "请打开手机 AstroBox 插件连接设备",
  itemName: "内容",
  progress: 0,
  lastSyncAt: 0,
  lastSummary: "",
  lastRemoteAck: null
}

function notify() {
  const snapshot = getSyncState()
  for (let i = 0; i < listeners.length; i++) {
    try {
      listeners[i](snapshot)
    } catch (e) {
      // ignore listener errors
    }
  }
}

function persistLinkMeta(connected, subLabel, force) {
  const now = Date.now()
  const flag = !!connected
  if (!force && lastPersistedConn === flag && now - lastMetaWriteAt < META_WRITE_THROTTLE_MS) {
    return
  }
  lastPersistedConn = flag
  lastMetaWriteAt = now
  try {
    setJson(LINK_META_KEY, {
      connected: flag,
      aliveAt: flag ? now : 0,
      subLabel: flag ? String(subLabel || "") : ""
    })
  } catch (e) {
    // ignore storage errors
  }
}

function persistLiveSync(phase, label, sub, prog, item) {
  const now = Date.now()
  if (phase === "syncing" && lastLivePhase === "syncing" && now - lastLiveWriteAt < 2500) return
  lastLivePhase = phase
  lastLiveWriteAt = now
  try {
    setJson(LIVE_META_KEY, {phase, label, sub, prog, item, ts: now})
  } catch (e) {}
}

export function hydrateLiveSync() {
  try {
    getJson(LIVE_META_KEY, null, (live) => {
      if (!live || typeof live !== "object" || !live.ts) return
      const age = Date.now() - Number(live.ts)
      if (live.phase === "syncing" && age < LIVE_CACHE_TTL_MS) {
        syncState.connected = true
        syncState.phase = "syncing"
        syncState.label = live.label || "正在同步"
        syncState.subLabel = live.sub || ""
        syncState.progress = Number(live.prog) || 0
        syncState.itemName = live.item || "内容"
        notify()
      } else if (live.phase === "success" && age < 6000 && syncState.phase !== "syncing") {
        syncState.connected = true
        syncState.phase = "success"
        syncState.label = live.label || "同步成功"
        syncState.subLabel = live.sub || ""
        syncState.progress = 100
        syncState.itemName = live.item || "内容"
        notify()
      }
    })
  } catch (e) {}
}

function hydrateLinkMeta() {
  if (hydratedMeta) return
  hydratedMeta = true
  hydrateLiveSync()
  try {
    getJson(LINK_META_KEY, null, (meta) => {
      if (!meta || typeof meta !== "object") return
      if (meta.connected && meta.aliveAt && Date.now() - Number(meta.aliveAt) < LINK_CACHE_TTL_MS) {
        if (!syncState.connected && syncState.phase === "waiting_conn") {
          syncState.connected = true
          syncState.phase = "waiting_file"
          syncState.label = "已连接 AstroBox"
          syncState.subLabel = meta.subLabel || "互联通道已连接，请在 AstroBox 插件推送内容"
          notify()
        }
      }
    })
  } catch (e) {
    // ignore storage errors
  }
}

function hasProcessed(key) {
  if (!key) return false
  return processedIds.indexOf(key) >= 0
}

function markProcessed(key) {
  if (!key) return
  if (processedIds.indexOf(key) >= 0) return
  processedIds.push(key)
  if (processedIds.length > 24) processedIds.shift()
}

function pruneStaleSessions() {
  const now = Date.now()
  const keys = Object.keys(chunkSessions)
  for (let i = 0; i < keys.length; i++) {
    const k = keys[i]
    if (!chunkSessions[k] || now - (chunkSessions[k].updatedAt || 0) > CHUNK_SESSION_TTL_MS) {
      delete chunkSessions[k]
    }
  }
}

function markConnected(subLabel, persist) {
  syncState.connected = true
  if (syncState.phase === "waiting_conn" || syncState.phase === "failed") {
    syncState.phase = "waiting_file"
    syncState.label = "已连接 AstroBox"
    syncState.subLabel = subLabel || "互联通道已连接，请在 AstroBox 插件推送内容"
  } else if (subLabel && syncState.phase === "waiting_file") {
    syncState.subLabel = subLabel
  }
  if (persist !== false) {
    persistLinkMeta(true, syncState.subLabel, false)
  }
  notify()
}

function markDisconnected(subLabel) {
  syncState.connected = false
  if (syncState.phase === "syncing") {
    syncState.phase = "failed"
    syncState.label = "同步失败"
    syncState.subLabel = subLabel || "连接已断开，请重试"
  } else {
    syncState.phase = "waiting_conn"
    syncState.label = "等待客户端连接"
    syncState.subLabel = subLabel || "请打开手机 AstroBox 插件连接设备"
  }
  persistLinkMeta(false, "", true)
  persistLiveSync(syncState.phase, syncState.label, syncState.subLabel, 0, syncState.itemName)
  notify()
}

function isReadyStateOpen(data) {
  if (data === 1 || data === "1" || data === true) return true
  if (!data || typeof data !== "object") return false
  const raw = data.status !== undefined ? data.status : data.readyState
  return Number(raw) === 1
}

function getAppVersionInfo() {
  try {
    const info = app && typeof app.getInfo === "function" ? app.getInfo() : null
    if (info && typeof info === "object") {
      return {
        ver: String(info.versionName || "1.0.70"),
        verCode: Number(info.versionCode) || 170
      }
    }
  } catch (e) {
    // ignore
  }
  return {ver: "1.0.70", verCode: 170}
}

function buildHelloFields() {
  const prof = getDeviceProfile()
  const vInfo = getAppVersionInfo()
  return {
    app: "SparkBox",
    ver: vInfo.ver,
    verCode: vInfo.verCode,
    cap: "chunk_ack,habit,ebook,ebook_v2,eb_turbo,eb_fec,timetable,backup,fx,passbox,todo,flashcards,marquee,ai,album,map",
    model: prof && prof.info ? prof.info.model : "Vela",
    shape: prof ? prof.shape : "rect",
    width: prof ? prof.width : 0,
    height: prof ? prof.height : 0
  }
}

function setSyncUi(phase, label, sub, prog, item) {
  syncState.phase = phase
  syncState.label = label
  if (sub !== undefined) syncState.subLabel = sub
  if (prog !== undefined) syncState.progress = prog
  if (item !== undefined) syncState.itemName = item
  persistLiveSync(syncState.phase, syncState.label, syncState.subLabel, syncState.progress, syncState.itemName)
  notify()
}

function bindCallbacks() {
  if (!conn) return

  conn.onopen = function() {
    lastRxAt = Date.now()
    markConnected("连接成功，请在 AstroBox 插件推送内容")
    sendPacket(Object.assign({op: "hello"}, buildHelloFields()))
  }

  conn.onclose = function() {
    markDisconnected("连接已断开，请打开手机 AstroBox 插件重连")
  }

  conn.onerror = function() {
    if (syncState.phase === "syncing") {
      syncState.phase = "failed"
      syncState.label = "同步失败"
      syncState.subLabel = "传输出现错误"
      persistLiveSync("failed", syncState.label, syncState.subLabel, 0, syncState.itemName)
      notify()
    }
  }

  conn.onmessage = function(ev) {
    lastRxAt = Date.now()
    markConnected()
    handleIncomingRaw(ev && ev.data !== undefined ? ev.data : ev)
  }
}

export function initInterconnect(forceRebind) {
  initDeviceProfile()
  hydrateLinkMeta()
  if (initialized && conn && !forceRebind) return
  try {
    if (!conn) {
      conn = interconnect.instance()
    }
    if (!conn) return
    initialized = true
    bindCallbacks()
    refreshConnectionState(null, {probe: false})
  } catch (e) {
    // keep current state; caller can run probeConnection()
  }
}

function ensureConn() {
  if (!conn || !initialized) {
    initInterconnect(false)
  }
  return conn
}

export function getSyncState() {
  return Object.assign({}, syncState)
}

export function subscribeSyncState(fn) {
  ensureConn()
  if (typeof fn !== "function") return function() {}
  listeners.push(fn)
  fn(getSyncState())
  return function unsubscribe() {
    const idx = listeners.indexOf(fn)
    if (idx >= 0) listeners.splice(idx, 1)
  }
}

export function resetSyncPhase() {
  if (syncState.connected) {
    syncState.phase = "waiting_file"
    syncState.label = "已连接 AstroBox"
    syncState.subLabel = "互联通道已连接，请在 AstroBox 插件推送内容"
  } else {
    syncState.phase = "waiting_conn"
    syncState.label = "等待客户端连接"
    syncState.subLabel = "请打开手机 AstroBox 插件连接设备"
  }
  syncState.progress = 0
  persistLiveSync(syncState.phase, syncState.label, syncState.subLabel, 0, syncState.itemName)
  notify()
}

export function refreshConnectionState(cb, opts) {
  const options = opts || {}
  const shouldProbe = options.probe !== false
  const forcePing = !!options.force
  const c = ensureConn()
  let settled = false
  const finish = (ok) => {
    if (settled) return
    settled = true
    if (typeof cb === "function") cb(!!ok)
  }

  const fallbackProbe = () => {
    if (!shouldProbe) {
      // Passive check: NEVER clobber an active verified AstroBox handshake!
      finish(syncState.connected)
      return
    }
    if (!forcePing && Date.now() - lastRxAt < RX_GRACE_MS && syncState.connected) {
      finish(true)
      return
    }
    if (!forcePing && Date.now() - lastPingAt < PING_THROTTLE_MS && syncState.connected) {
      finish(true)
      return
    }
    lastPingAt = Date.now()
    const invoked = sendHandshakePing((sendOk) => {
      if (sendOk) {
        markConnected("互联通道已连接，请在 AstroBox 插件推送内容")
        finish(true)
      } else if (Date.now() - lastRxAt < RX_GRACE_MS || syncState.phase === "syncing") {
        markConnected()
        finish(true)
      } else {
        markDisconnected()
        finish(false)
      }
    })
    if (!invoked) {
      if (Date.now() - lastRxAt < RX_GRACE_MS || syncState.phase === "syncing") {
        markConnected()
        finish(true)
      } else {
        markDisconnected()
        finish(false)
      }
    }
  }

  if (!c || typeof c.getReadyState !== "function") {
    fallbackProbe()
    return
  }
  try {
    c.getReadyState({
      success(data) {
        if (isReadyStateOpen(data)) {
          markConnected("互联通道已连接，请在 AstroBox 插件推送内容")
          if (options.ping && (forcePing || Date.now() - lastPingAt >= PING_THROTTLE_MS)) {
            lastPingAt = Date.now()
            sendHandshakePing()
          }
          finish(true)
          return
        }
        // AstroBox QAIC frequently reports getReadyState().status === 2 until BasicInfo handshake runs;
        // trigger throttled conn.diagnosis() so Vela asks AstroBox for SYNC_PHONE_APP_STATUS(Connected).
        if (typeof c.diagnosis === "function" && (forcePing || Date.now() - lastDiagnosisAt > 5000)) {
          lastDiagnosisAt = Date.now()
          try {
            c.diagnosis({timeout: 5000, success() {}, fail() {}})
          } catch (e) {}
        }
        fallbackProbe()
      },
      fail() {
        fallbackProbe()
      }
    })
  } catch (e) {
    fallbackProbe()
  }
}

export function probeConnection(cb, force) {
  initInterconnect(true)
  refreshConnectionState(cb, {probe: true, ping: true, force: !!force})
}

export function sendPacket(payload, cb) {
  const c = ensureConn()
  if (!c || typeof c.send !== "function") {
    if (typeof cb === "function") cb(false, "interconnect unavailable")
    return false
  }
  const msg = Object.assign({v: PROTO_VERSION, ts: Date.now()}, payload || {})
  // Auto-adapt Object vs JSON-string payload across Xiaomi Vela firmwares & AstroBox hosts
  const doSend = (useStr, canFallback) => {
    const dataPayload = useStr ? JSON.stringify(msg) : msg
    try {
      c.send({
        data: dataPayload,
        success() {
          preferStrPayload = useStr
          markConnected()
          if (typeof cb === "function") cb(true)
        },
        fail(data, code) {
          if (canFallback) {
            doSend(!useStr, false)
            return
          }
          if (typeof cb === "function") cb(false, `${code || ""} ${data || ""}`)
        }
      })
      return true
    } catch (e) {
      if (canFallback) {
        return doSend(!useStr, false)
      }
      if (typeof cb === "function") cb(false, String(e))
      return false
    }
  }
  return doSend(preferStrPayload, true)
}

export function sendHandshakePing(cb) {
  return sendPacket(Object.assign({op: "ping"}, buildHelloFields()), cb)
}

export function sendRemoteCommand(cmd, cb) {
  return sendPacket({op: "remote", cmd}, (ok, err) => {
    if (!ok) {
      syncState.connected = false
      notify()
    }
    if (typeof cb === "function") cb(ok, err)
  })
}

export function requestFeedSync(cb) {
  return sendPacket({op: "pull", kind: "feed"}, cb)
}

export function requestMapTileFromPlugin(src, z, x, y, cb) {
  return sendPacket({op: "pull", kind: "map_tile", src: String(src || "amap"), z: Math.round(Number(z) || 14), x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0)}, cb)
}

export function exportMapGpsToPlugin(lat, lon, acc, cb) {
  return sendPacket({op: "map_gps", lat: Number(Number(lat).toFixed(6)), lon: Number(Number(lon).toFixed(6)), acc: Math.round(Number(acc) || 0)}, cb)
}

export function exportNoteToPhone(note, cb) {
  const n = note && typeof note === "object" ? note : {}
  return sendPacket(
    {
      op: "export_note",
      title: trimUtf8Bytes(String(n.title || "未命名便签"), 48),
      content: trimUtf8Bytes(String(n.content || ""), 210)
    },
    cb
  )
}

function handleIncomingRaw(raw) {
  let msg = raw
  for (let pass = 0; pass < 3; pass++) {
    if (typeof msg === "string") {
      const trimmed = msg.replace(/^\uFEFF/, "").replace(/\u0000+$/g, "").trim()
      if (!trimmed) return
      try {
        msg = JSON.parse(trimmed)
        continue
      } catch (e) {
        if (pass === 0) {
          // Never save corrupted/truncated JSON protocol packets as bogus notes!
          if (trimmed.charAt(0) === "{" || trimmed.charAt(0) === "[") {
            syncState.phase = "failed"
            syncState.label = "数据包解析异常"
            syncState.subLabel = "请保持蓝牙靠近后重新同步"
            notify()
            return
          }
          applyIncomingPayload("note", "手机传输文本", raw, () => {})
        }
        return
      }
    }
    if (msg && typeof msg === "object") {
      if (msg.op) break
      if (msg.data !== undefined && msg.data !== msg && (typeof msg.data === "object" || typeof msg.data === "string")) {
        msg = msg.data
        continue
      }
      break
    }
    return
  }
  if (!msg || typeof msg !== "object") return

  if (msg.op === "ping") {
    sendPacket(Object.assign({op: "pong"}, buildHelloFields()))
    markConnected("已与 AstroBox 插件握手成功")
    return
  }

  if (msg.op === "pong") {
    markConnected("已与 AstroBox 插件握手成功")
    return
  }

  if (msg.op === "remote_ack") {
    syncState.lastRemoteAck = {
      cmd: String(msg.cmd || ""),
      ok: !!msg.ok,
      detail: String(msg.detail || (msg.ok ? "已执行" : "执行失败")),
      ts: Date.now()
    }
    notify()
    return
  }

  if (msg.op === "push") {
    const dedupKey = msg.id ? "p:" + String(msg.id) : ""
    if (dedupKey && hasProcessed(dedupKey)) {
      sendPacket({op: "ack", id: msg.id || "", ok: true})
      return
    }
    if (dedupKey && inFlightIds[dedupKey]) return
    if (dedupKey) inFlightIds[dedupKey] = 1
    const kind = msg.kind || "note"
    const title = msg.title || kindLabel(kind)
    syncState.phase = "syncing"
    syncState.label = "正在同步"
    syncState.itemName = title
    syncState.progress = 50
    notify()

    applyIncomingPayload(kind, title, msg.data, (ok, summary) => {
      if (dedupKey) delete inFlightIds[dedupKey]
      if (ok && dedupKey) markProcessed(dedupKey)
      syncState.phase = ok ? "success" : "failed"
      syncState.label = ok ? "同步成功" : "同步失败"
      syncState.subLabel = summary || (ok ? "内容已保存到手环" : "数据保存失败")
      syncState.progress = ok ? 100 : 60
      syncState.lastSyncAt = Date.now()
      syncState.lastSummary = summary || title
      persistLiveSync(syncState.phase, syncState.label, syncState.subLabel, syncState.progress, title)
      notify()
      sendPacket({op: "ack", id: msg.id || "", ok})
    })
    return
  }

  if (msg.op === "ai_cfg_pull" || msg.op === "ai_mem_pull") {
    const isMem = msg.op === "ai_mem_pull"
    getJson(isMem ? "ai_memory" : "ai_config", isMem ? [] : null, (raw) => {
      let out
      if (isMem) {
        const items = Array.isArray(raw) ? raw.filter((x) => typeof x === "string" && x.trim()).slice(0, 24) : []
        out = {items, ts: Date.now()}
      } else {
        const provs = raw && Array.isArray(raw.providers) ? raw.providers.slice(0, 12) : []
        out = {
          activeId: (raw && raw.activeId) || (provs[0] && provs[0].id) || "",
          providers: provs,
          systemPrompt: (raw && raw.systemPrompt) || ""
        }
      }
      const s = JSON.stringify(out)
      const bytes = []
      for (let i = 0; i < s.length; i++) {
        let cp = s.charCodeAt(i)
        if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
          const lo = s.charCodeAt(++i)
          cp = 0x10000 + (((cp - 0xd800) << 10) | (lo - 0xdc00))
        }
        if (cp < 0x80) bytes.push(cp)
        else if (cp < 0x800) bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
        else if (cp < 0x10000) bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
        else bytes.push(0xf0 | (cp >> 18), 0x80 | ((cp >> 12) & 0x3f), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
      }
      const b64c = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
      let b64 = ""
      for (let i = 0; i < bytes.length; i += 3) {
        const a = bytes[i], b = i + 1 < bytes.length ? bytes[i + 1] : 0, c = i + 2 < bytes.length ? bytes[i + 2] : 0
        const n = (a << 16) | (b << 8) | c
        b64 += b64c[(n >> 18) & 63] + b64c[(n >> 12) & 63] + (i + 1 < bytes.length ? b64c[(n >> 6) & 63] : "=") + (i + 2 < bytes.length ? b64c[n & 63] : "=")
      }
      const eid = String(msg.id || (isMem ? "mem_" : "cfg_") + (Date.now() % 1000000))
      const parts = []
      for (let i = 0; i < b64.length; i += 120) parts.push(b64.slice(i, i + 120))
      if (!parts.length) parts.push("")
      let idx = 0
      const pushNext = () => {
        if (idx >= parts.length) return
        const cur = idx++
        sendPacket({op: isMem ? "ai_mem_export" : "ai_cfg_export", id: eid, seq: cur, tot: parts.length, b: parts[cur]}, () => {
          if (idx < parts.length) setTimeout(pushNext, 90)
        })
      }
      pushNext()
    })
    return
  }

  if (msg.op === "backup_req") {
    if (backupSending) return
    backupSending = true
    const bid = String(msg.id || "bk_" + Date.now())
    const out = {}
    let left = BACKUP_KEYS.length
    setSyncScreenAwake(true)
    const finishRead = () => {
      const raw = JSON.stringify({v: 1, ts: Date.now(), data: out})
      // Keep each framed backup_part strictly <= 280B UTF-8 (safe on all 360B Vela BLE MTUs)
      const parts = utf8JsonChunk(raw, 150)
      let idx = 0
      let retries = 0
      const sendNext = () => {
        if (!backupSending) return
        if (idx >= parts.length) {
          backupSending = false
          setSyncScreenAwake(false)
          setSyncUi("success", "备份已导出", `已发送 ${parts.length} 片数据至手机`, 100, "数据备份")
          return
        }
        setSyncScreenAwake(true)
        const cur = idx
        sendPacket({op: "backup_part", id: bid, seq: cur, tot: parts.length, b: parts[cur]}, (ok) => {
          if (!backupSending) return
          if (ok) {
            idx++
            retries = 0
            setSyncUi("syncing", "正在导出备份", `${idx}/${parts.length}`, Math.min(99, Math.round((idx / parts.length) * 100)), "数据备份")
            backupTimer = setTimeout(sendNext, 60)
          } else if (retries < 2) {
            retries++
            backupTimer = setTimeout(sendNext, 140)
          } else {
            backupSending = false
            setSyncScreenAwake(false)
            setSyncUi("failed", "备份导出失败", `第 ${cur + 1}/${parts.length} 片发送失败`, 0, "数据备份")
          }
        })
      }
      sendNext()
    }
    for (let i = 0; i < BACKUP_KEYS.length; i++) {
      const k = BACKUP_KEYS[i]
      getJson(k, null, (val) => {
        if (val !== null && val !== undefined) out[k] = val
        if (--left <= 0) finishRead()
      })
    }
    return
  }

  if (
    msg.op === "eb_init" ||
    msg.op === "eb_chk" ||
    msg.op === "eb_toc" ||
    msg.op === "eb_ch" ||
    msg.op === "eb_fec" ||
    msg.op === "eb_done"
  ) {
    if (ebookHandler) {
      ebookHandler(msg, {
        sendPacket,
        setAwake: setSyncScreenAwake,
        setUi: setSyncUi,
        onSummary(summary) {
          syncState.lastSyncAt = Date.now()
          syncState.lastSummary = summary
        }
      })
    } else if (msg.op === "eb_init" && Date.now() - ebookRouteAt > 2000) {
      ebookRouteAt = Date.now()
      setJson("pending_eb_init", {msg, ts: Date.now()}, () => {
        try {
          router.push({uri: "/pages/sync"})
        } catch (e) {}
      })
    } else if (msg.tx) {
      // Never silently drop ebook packets on non-ebook pages: tell plugin to re-init on sync page
      const k = msg.op === "eb_toc" ? "toc" : msg.op === "eb_done" ? "done" : String(msg.k || "ch")
      sendPacket({op: "eb_ack", tx: String(msg.tx), k, c: Number(msg.c) || 0, ok: false, err: "no_sess"})
    }
    return
  }

  if (msg.op === "chunk_chk") {
    const tx = String(msg.tx || "")
    if (!tx) return
    if (hasProcessed("tx:" + tx)) {
      sendPacket({op: "ack", tx, ok: true})
      return
    }
    const sess = chunkSessions[tx]
    if (sess && sess.committing) return
    const tot = sess ? sess.total : Math.max(1, Number(msg.total) || 1)
    sendPacket({op: "chunk_ack", tx, seq: -1, miss: findMissingSeqs(sess ? sess.parts : [], tot, true).join(",")})
    return
  }

  if (msg.op === "chunk") {
    pruneStaleSessions()
    setSyncScreenAwake(true)
    const tx = String(msg.tx || "default")
    const seq = Number(msg.seq)
    const total = Math.max(1, Number(msg.total) || 1)
    if (isNaN(seq) || seq < 0 || seq >= total) return

    const dedupKey = "tx:" + tx
    if (hasProcessed(dedupKey)) {
      sendPacket({op: "chunk_ack", tx, seq})
      sendPacket({op: "ack", tx, ok: true})
      return
    }

    if (!chunkSessions[tx] || chunkSessions[tx].total !== total) {
      const incomingKind = msg.kind || "lyrics"
      const oldKeys = Object.keys(chunkSessions)
      for (let i = 0; i < oldKeys.length; i++) {
        if (chunkSessions[oldKeys[i]] && chunkSessions[oldKeys[i]].kind === incomingKind) {
          delete chunkSessions[oldKeys[i]]
        }
      }
      chunkSessions[tx] = {
        kind: incomingKind,
        title: msg.title || kindLabel(incomingKind),
        ext: String(msg.ext || (incomingKind === "album" || incomingKind === "map_tile" ? "jpg" : "txt")).slice(0, 10),
        w: Number(msg.w) || 0,
        h: Number(msg.h) || 0,
        src: msg.src ? String(msg.src).slice(0, 12) : "amap",
        z: msg.z !== undefined ? Number(msg.z) : 0,
        x: msg.x !== undefined ? Number(msg.x) : -1,
        y: msg.y !== undefined ? Number(msg.y) : -1,
        total,
        parts: new Array(total),
        received: 0,
        committing: false,
        updatedAt: Date.now()
      }
    }

    const sess = chunkSessions[tx]
    if (sess.committing) return
    sess.updatedAt = Date.now()
    // Backfill title/ext/dimensions/tile coords if seq === 0 arrived out-of-order after seq > 0
    if (seq === 0) {
      if (msg.title) sess.title = String(msg.title)
      if (msg.ext) sess.ext = String(msg.ext).slice(0, 10)
      if (msg.w) sess.w = Number(msg.w) || 0
      if (msg.h) sess.h = Number(msg.h) || 0
      if (msg.src) sess.src = String(msg.src).slice(0, 12)
      if (msg.z !== undefined) sess.z = Number(msg.z)
      if (msg.x !== undefined) sess.x = Number(msg.x)
      if (msg.y !== undefined) sess.y = Number(msg.y)
    }

    if (sess.parts[seq] === undefined) {
      sess.parts[seq] = String(msg.body || "")
      sess.received++
    }

    const pct = Math.min(99, Math.round((sess.received / sess.total) * 100))
    if (sess.received < sess.total) {
      if (!msg.q) {
        sendPacket({op: "chunk_ack", tx, seq})
        setSyncUi("syncing", "正在同步", undefined, pct, sess.title)
      } else {
        if (msg.f || seq === sess.total - 1) {
          sendPacket({op: "chunk_ack", tx, seq, miss: findMissingSeqs(sess.parts, sess.total, true).join(",")})
          setSyncUi("syncing", "正在同步", undefined, pct, sess.title)
        } else if (sess.received === 1 || sess.received % 4 === 0) {
          setSyncUi("syncing", "正在同步", undefined, pct, sess.title)
        }
      }
      return
    }

    sess.committing = true
    const fullText = sess.parts.join("")
    let parsedData = fullText
    if (sess.kind === "album") {
      parsedData = {b64: fullText, ext: sess.ext || "jpg", w: sess.w || 0, h: sess.h || 0}
    } else if (sess.kind === "map_tile") {
      parsedData = {b64: fullText, ext: sess.ext || "jpg", src: sess.src || "amap", z: sess.z, x: sess.x, y: sess.y}
    } else if (sess.kind !== "lyrics" && sess.kind !== "note" && sess.kind !== "ebook") {
      try {
        parsedData = JSON.parse(fullText)
      } catch (e) {
        delete chunkSessions[tx]
        setSyncScreenAwake(false)
        setSyncUi("failed", "同步失败", "分片重组 JSON 解析失败，请重试", pct)
        sendPacket({op: "ack", tx, ok: false})
        return
      }
    }
    applyIncomingPayload(sess.kind, sess.title, parsedData, (ok, summary) => {
      if (ok) markProcessed(dedupKey)
      delete chunkSessions[tx]
      setSyncScreenAwake(false)
      syncState.lastSyncAt = Date.now()
      syncState.lastSummary = summary || sess.title
      setSyncUi(ok ? "success" : "failed", ok ? "同步成功" : "同步失败", summary || (ok ? "同步完成" : "数据保存失败"), ok ? 100 : pct)
      sendPacket(ok ? {op: "ack", tx, ok: true} : {op: "ack", tx, ok: false, err: trimUtf8Bytes(String(summary || "数据保存失败"), 80)})
    })
  }
}

const KIND_LABELS = {note: "便签", lyrics: "长文", ebook: "电子书", album: "相册", map_tile: "地图瓦片", map_pack: "离线地图", map_pin: "地图标点", map_gpx: "GPX轨迹", map_loc: "地图定位", map_nav: "地图导航", timetable: "课表", target: "目标日", code: "快捷码", totp: "口令", habit: "打卡", feed: "资讯", passbox: "票夹", todo: "待办", fx: "汇率", flashcards: "词卡", marquee: "弹幕", ai_cfg: "AI配置", ai_skills: "AI Skills", ai_memory: "AI 记忆", restore: "还原"}
function kindLabel(k) {
  return KIND_LABELS[k] || "内容"
}

function saveListItem(key, limit, buildItem, okMsg, done) {
  getJson(key, [], (list) => {
    const arr = Array.isArray(list) ? list : []
    const item = buildItem(arr)
    if (!item) {
      done(false, "内容无效或为空")
      return
    }
    arr.unshift(item)
    setJson(key, arr.slice(0, limit), (ok) => done(!!ok, ok ? okMsg : "本地存储写入失败"))
  })
}

function applyIncomingPayload(kind, title, data, done) {
  const now = Date.now()
  if (kind === "note") {
    saveListItem(
      "notes",
      30,
      () => ({id: "n_" + now, title: String(title || "手机便签").slice(0, 32), content: String(typeof data === "string" ? data : (data && data.content) || "").slice(0, 1200), updatedAt: now}),
      `已保存便签「${title}」`,
      done
    )
    return
  }
  if (kind === "lyrics") {
    saveListItem(
      "reader_docs",
      12,
      () => ({id: "r_" + now, title: String(title || "歌词文本").slice(0, 32), body: String(typeof data === "string" ? data : (data && data.body) || "").slice(0, 6000), progress: 0, updatedAt: now}),
      `已接收文本「${title}」`,
      done
    )
    return
  }
  if (kind === "target") {
    saveListItem(
      "targets",
      20,
      () => (data && data.name && data.date ? {id: "t_" + now, name: String(data.name), date: String(data.date), type: data.type === "anniversary" ? "anniversary" : "countdown"} : null),
      `已添加目标日「${(data && data.name) || title}」`,
      done
    )
    return
  }
  if (kind === "code") {
    const val = typeof data === "string" ? data : String((data && data.value) || "")
    const wantBarcode = data && data.format === "barcode"
    const fmt = wantBarcode && /^[\x20-\x7E]{1,20}$/.test(val) ? "barcode" : "qrcode"
    saveListItem(
      "saved_codes",
      20,
      () => (val ? {id: "c_" + now, label: title || (data && data.label) || "手机生码", value: val, format: fmt} : null),
      `已添加生码「${title}」`,
      done
    )
    return
  }
  if (kind === "totp") {
    saveListItem(
      "totp_accounts",
      20,
      () => (data && data.secret ? {id: "otp_" + now, issuer: String(data.issuer || title || "Account"), secret: String(data.secret).replace(/\s+/g, "").toUpperCase()} : null),
      `已添加口令「${(data && data.issuer) || title}」`,
      done
    )
    return
  }
  if (kind === "ebook") {
    done(false, "请在同步页或电子书页导入")
    return
  }
  if (kind === "album") {
    const o = typeof data === "string" ? {b64: data, ext: "jpg"} : data && typeof data === "object" ? data : {}
    saveAlbumPhotoFromBase64(
      {
        name: String(title || o.name || "手表照片").slice(0, 24),
        ext: o.ext || "jpg",
        w: o.w || 0,
        h: o.h || 0,
        b64: o.b64 || o.data || ""
      },
      (ok, summary) => done(!!ok, summary)
    )
    return
  }
  if (kind === "map_tile") {
    const o = data && typeof data === "object" ? data : {}
    saveMapTileFromBase64(
      {
        src: o.src || "amap",
        z: o.z,
        x: o.x,
        y: o.y,
        ext: o.ext || "jpg",
        b64: o.b64 || o.data || ""
      },
      (ok, summary, uri) => {
        if (ok && mapSyncListener) {
          try {
            mapSyncListener({kind: "map_tile", src: o.src || "amap", z: o.z, x: o.x, y: o.y, uri})
          } catch (e) {}
        }
        done(!!ok, summary)
      }
    )
    return
  }
  if (kind === "map_pack") {
    saveMapPackMeta(data, (ok, summary) => {
      if (ok && mapSyncListener) {
        try {
          mapSyncListener({kind: "map_pack", data})
        } catch (e) {}
      }
      done(!!ok, summary)
    })
    return
  }
  if (kind === "map_pin") {
    saveMapPin(data, (ok, summary) => {
      if (ok && mapSyncListener) {
        try {
          mapSyncListener({kind: "map_pin", data})
        } catch (e) {}
      }
      done(!!ok, summary)
    })
    return
  }
  if (kind === "map_gpx") {
    saveMapTrack(data, (ok, summary) => {
      if (ok && mapSyncListener) {
        try {
          mapSyncListener({kind: "map_gpx", data})
        } catch (e) {}
      }
      done(!!ok, summary)
    })
    return
  }
  if (kind === "map_loc") {
    const o = data && typeof data === "object" ? data : null
    if (!o || isNaN(Number(o.lat)) || isNaN(Number(o.lon))) return done(false, "定位坐标无效")
    loadMapMeta((meta) => {
      meta.lat = Number(o.lat)
      meta.lon = Number(o.lon)
      if (o.z !== undefined) meta.z = Math.max(10, Math.min(17, Math.round(Number(o.z) || meta.z)))
      if (o.src) meta.src = String(o.src)
      saveMapMeta(meta, (ok) => {
        if (ok && mapSyncListener) {
          try {
            mapSyncListener({kind: "map_loc", data: meta})
          } catch (e) {}
        }
        done(!!ok, ok ? `已跳转到「${String(o.name || title || "目标位置").slice(0, 16)}」` : "定位保存失败")
      })
    })
    return
  }
  if (kind === "map_nav") {
    const o = data && typeof data === "object" ? Object.assign({}, data) : null
    if (!o || isNaN(Number(o.destLat)) || isNaN(Number(o.destLon))) return done(false, "导航路线无效")
    if (o.phase !== "active") o.phase = "preview"
    setJson("map_nav", o, (ok) => {
      if (ok && mapSyncListener) {
        try {
          mapSyncListener({kind: "map_nav", data: o})
        } catch (e) {}
      }
      done(!!ok, ok ? `已推送路线预览「${String(o.destName || title || "目的地").slice(0, 14)}」` : "路线保存失败")
    })
    return
  }
  if (kind === "timetable") {
    if (data && typeof data === "object" && !Array.isArray(data) && data.mode === "day" && data.day !== undefined) {
      const dk = String(Math.max(0, Math.min(6, Number(data.day) || 0)))
      getJson("timetable", {0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: []}, (cur) => {
        const m = Object.assign({0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: []}, cur || {})
        m[dk] = Array.isArray(data.items) ? data.items : []
        setJson("timetable", m, (ok) => done(!!ok, ok ? "当天课程表已更新" : "课表写入失败"))
      })
    } else if (data && typeof data === "object") {
      const norm = {0: [], 1: [], 2: [], 3: [], 4: [], 5: [], 6: []}
      for (let i = 0; i < 7; i++) {
        const ls = Array.isArray(data) ? data[i] : data[i] || data[String(i)]
        norm[i] = Array.isArray(ls) ? ls : []
      }
      setJson("timetable", norm, (ok) => done(!!ok, ok ? "整周课程表已更新" : "课表写入失败"))
    } else done(false, "课表格式错误")
    return
  }
  if (kind === "habit") {
    getJson("habits", null, (list) => {
      const existing = Array.isArray(list) ? list : []
      const mode = data && typeof data === "object" && data.mode === "replace" ? "replace" : "add"
      const raw = typeof data === "string" ? data.split(/\r?\n/) : Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : data && data.name ? [data.name] : []
      const names = []
      for (let i = 0; i < raw.length; i++) {
        const n = String(typeof raw[i] === "string" ? raw[i] : (raw[i] && raw[i].name) || "").trim()
        if (n && names.indexOf(n) < 0) names.push(n.slice(0, 24))
      }
      if (!names.length) return done(false, "打卡项名称为空")
      const byName = {}
      for (let i = 0; i < existing.length; i++) if (existing[i] && existing[i].name) byName[existing[i].name] = existing[i]
      const next = mode === "replace" ? [] : existing.slice()
      for (let i = 0; i < names.length && next.length < 16; i++) {
        if (mode === "replace") next.push(byName[names[i]] || {id: "h_" + now + "_" + i, name: names[i], streak: 0, total: 0, lastDate: ""})
        else if (!byName[names[i]]) {
          byName[names[i]] = true
          next.push({id: "h_" + now + "_" + i, name: names[i], streak: 0, total: 0, lastDate: ""})
        }
      }
      setJson("habits", next.slice(0, 16), (ok) => done(!!ok, ok ? `已同步日常打卡（共 ${next.length} 项）` : "打卡写入失败"))
    })
    return
  }
  if (kind === "ai_cfg") {
    if (!data || typeof data !== "object") return done(false, "AI 配置无效")
    return getJson("ai_config", {}, (c) => {
      const cur = c && typeof c === "object" ? c : {}
      const curP = Array.isArray(cur.providers) ? cur.providers : []
      let provs = curP.slice(0, 5)
      if (Array.isArray(data.providers)) {
        if (data.mode === "replace") {
          provs = data.providers.slice(0, 5)
        } else {
          const merged = []
          const addP = (p) => {
            if (!p || typeof p !== "object" || merged.length >= 5) return
            const u = String(p.baseUrl || p.url || "").trim().toLowerCase()
            const m = String(p.model || "").trim().toLowerCase()
            const id = String(p.id || "")
            if (!u && !m) return
            if (!merged.some((x) => (id && x.id === id) || (u && m && String(x.baseUrl || "").toLowerCase() === u && String(x.model || "").toLowerCase() === m))) {
              merged.push(p)
            }
          }
          for (let i = 0; i < data.providers.length; i++) addP(data.providers[i])
          for (let i = 0; i < curP.length; i++) addP(curP[i])
          provs = merged
        }
      }
      const ws = data.webSearch !== undefined ? data.webSearch !== false : cur.webSearch !== false
      const ag = data.agentEnabled !== undefined ? data.agentEnabled !== false : cur.agentEnabled !== false
      const ad = (Array.isArray(cur.agentDenied) ? cur.agentDenied : []).filter((x) => (data.webSearch === undefined || x !== "web_search") && (data.agentEnabled === undefined || x !== "master"))
      if (data.webSearch !== undefined && !ws) ad.push("web_search")
      if (data.agentEnabled !== undefined && !ag) ad.push("master")
      const next = Object.assign({connMode: "plugin", memoryEnabled: true, autoMemory: true, webSearch: true, agentEnabled: true, kbType: "QWERTY"}, cur, data, {webSearch: ws, agentEnabled: ag, agentDenied: ad, providers: provs})
      setJson("ai_config", next, (ok) => done(!!ok, ok ? `AI 配置已更新 (${provs.length}/5)` : "写入失败"))
    })
  }
  if (kind === "ai_skills") {
    const rawItems = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : data && Array.isArray(data.skills) ? data.skills : null
    if (!rawItems) return done(false, "Skills 数据无效")
    const incItems = []
    for (let i = 0; i < rawItems.length && incItems.length < 5; i++) {
      const s = rawItems[i]
      if (!s || typeof s !== "object") continue
      const prompt = String(s.prompt || s.content || "").trim().slice(0, 1250)
      if (!prompt) continue
      incItems.push({
        id: String(s.id || "sk_" + (i + 1)).slice(0, 28),
        name: String(s.name || "Skill").trim().slice(0, 20),
        desc: String(s.desc || s.description || "").trim().slice(0, 48),
        cat: s.cat === "persona" ? "persona" : "skill",
        prompt
      })
    }
    const mode = data && data.mode === "replace" ? "replace" : "merge"
    const incAct = data && Array.isArray(data.activeIds) ? data.activeIds : data && data.activeId ? [data.activeId] : []
    return getJson("ai_skills", null, (cur) => {
      const merged = [], incIdMap = Object.create(null)
      for (let i = 0; i < incItems.length; i++) incIdMap[incItems[i].id] = 1
      const pushU = (sk) => {
        if (!sk || !sk.prompt || merged.length >= 5) return
        if (!merged.some((x) => x.id === sk.id || x.name === sk.name)) merged.push(sk)
      }
      for (let i = 0; i < incItems.length; i++) pushU(incItems[i])
      if (mode !== "replace" && incItems.length > 0 && cur && Array.isArray(cur.items)) {
        for (let i = 0; i < cur.items.length; i++) pushU(cur.items[i])
      }
      const actIds = []
      const addA = (id) => {
        const s = String(id || "")
        if (s && actIds.length < 5 && actIds.indexOf(s) < 0 && merged.some((x) => x.id === s)) actIds.push(s)
      }
      for (let i = 0; i < incAct.length; i++) addA(incAct[i])
      if (mode !== "replace" && cur) {
        const oldAct = Array.isArray(cur.activeIds) ? cur.activeIds : cur.activeId ? [cur.activeId] : []
        for (let i = 0; i < oldAct.length; i++) {
          const oid = String(oldAct[i] || "")
          if (oid && !incIdMap[oid]) addA(oid)
        }
      }
      setJson("ai_skills", {activeId: actIds[0] || "", activeIds: actIds, items: merged, updatedAt: now}, (ok) => done(!!ok, ok ? `已同步 ${merged.length} 个 AI Skills` : "Skills 写入失败"))
    })
  }
  if (kind === "ai_memory") {
    const rawItems = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : null
    if (!rawItems) return done(false, "记忆数据无效")
    const items = []
    for (let i = 0; i < rawItems.length && items.length < 24; i++) {
      const t = String(rawItems[i] || "").trim().slice(0, 60)
      if (t.length >= 2 && items.indexOf(t) < 0) items.push(t)
    }
    return setJson("ai_memory", items, (ok) => done(!!ok, ok ? `已同步 ${items.length} 条 AI 记忆` : "记忆写入失败"))
  }
  if (kind === "feed") {
    if (!data || typeof data !== "object") return done(false, "资讯数据无效")
    const dataTasks = []
    if (data.weather && typeof data.weather === "object" && data.weather.city) dataTasks.push({key: "live_weather", val: data.weather})
    if (Array.isArray(data.news) && data.news.length > 0) dataTasks.push({key: "live_news", val: data.news})
    if (Array.isArray(data.stocks) && data.stocks.length > 0) dataTasks.push({key: "live_stocks", val: data.stocks})
    if (!dataTasks.length) return done(false, "资讯内容为空")
    let left = dataTasks.length
    let dataOk = false
    for (let i = 0; i < dataTasks.length; i++) {
      setJson(dataTasks[i].key, dataTasks[i].val, (ok) => {
        if (ok) dataOk = true
        if (--left <= 0) {
          if (dataOk) setJson("live_feed_meta", {updatedAt: data.updatedAt || now}, () => done(true, "天气/新闻/股市已更新"))
          else done(false, "存储写入失败")
        }
      })
    }
    return
  }
  if (kind === "passbox") {
    getJson("passbox", [], (list) => {
      const arr = Array.isArray(list) ? list.slice() : []
      const items = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : [data]
      let added = 0
      for (let i = items.length - 1; i >= 0; i--) {
        const it = items[i]
        const code = it && typeof it === "object" ? String(it.code || it.title || "").trim() : ""
        if (!code) continue
        arr.unshift({id: "pb_" + now + "_" + i, kind: String(it.kind || "pickup"), code: code.slice(0, 28), place: String(it.place || "").trim().slice(0, 24), note: String(it.note || "").trim().slice(0, 40), done: false, ts: now})
        added++
      }
      if (!added) return done(false, "票夹内容为空")
      setJson("passbox", arr.slice(0, 30), (ok) => done(!!ok, ok ? `已添加 ${added} 条票夹` : "票夹写入失败"))
    })
    return
  }
  if (kind === "todo") {
    getJson("todos", [], (list) => {
      const rep = data && typeof data === "object" && data.mode === "replace"
      const raw = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : []
      const base = rep ? [] : Array.isArray(list) ? list.slice() : []
      let added = 0
      for (let i = raw.length - 1; i >= 0 && base.length < 40; i--) {
        const txt = String(typeof raw[i] === "string" ? raw[i] : (raw[i] && raw[i].text) || "").trim()
        if (txt) {
          base.unshift({id: "td_" + now + "_" + i, text: txt.slice(0, 32), done: !!(raw[i] && raw[i].done)})
          added++
        }
      }
      if (!added && !rep) return done(false, base.length >= 40 && raw.length > 0 ? "待办已达上限(40)" : "待办内容为空")
      setJson("todos", base.slice(0, 40), (ok) => done(!!ok, ok ? `已同步 ${added} 项待办` : "待办写入失败"))
    })
    return
  }
  if (kind === "fx") {
    if (data && typeof data === "object" && data.rates && typeof data.rates === "object") {
      setJson("fx_rates", {base: String(data.base || "CNY"), rates: data.rates, updatedAt: data.updatedAt || now}, (ok) => done(!!ok, ok ? "实时汇率已更新" : "汇率写入失败"))
    } else done(false, "汇率数据无效")
    return
  }
  if (kind === "flashcards") {
    const rep = data && typeof data === "object" && data.mode === "replace"
    const raw = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : []
    const deck = String((data && data.deck) || title || "自定义词卡").slice(0, 20)
    getJson("custom_flashcards", {deck, items: []}, (cur) => {
      const base = rep || !cur || !Array.isArray(cur.items) ? [] : cur.items.slice()
      let added = 0
      for (let i = 0; i < raw.length && base.length < 120; i++) {
        const it = raw[i]
        const q = it && typeof it === "object" ? String(it.q || it.front || it.w || "").trim() : ""
        const a = it && typeof it === "object" ? String(it.a || it.back || it.m || "").trim() : ""
        if (q && a) {
          base.push({q: q.slice(0, 48), a: a.slice(0, 80), ok: false})
          added++
        }
      }
      if (!added) return done(false, base.length >= 120 && raw.length > 0 ? "词卡已达上限(120)" : "未解析到有效词卡")
      setJson("custom_flashcards", {deck, items: base.slice(0, 120), updatedAt: now}, (ok) => done(!!ok, ok ? `已导入 ${added} 张词卡` : "词卡写入失败"))
    })
    return
  }
  if (kind === "marquee") {
    const text = String(typeof data === "string" ? data : (data && data.text) || "").trim()
    if (!text) return done(false, "弹幕内容为空")
    getJson("marquee_custom", {text: "", color: "#2b86ff", history: []}, (cur) => {
      const hist = cur && Array.isArray(cur.history) ? cur.history.filter((x) => x !== text) : []
      hist.unshift(text.slice(0, 80))
      setJson("marquee_custom", {text: text.slice(0, 80), color: (data && data.color) || (cur && cur.color) || "#2b86ff", layoutMode: (data && data.layoutMode) || (cur && cur.layoutMode) || "vertical", history: hist.slice(0, 10), updatedAt: now}, (ok) => done(!!ok, ok ? "自定义弹幕已同步" : "弹幕写入失败"))
    })
    return
  }
  if (kind === "restore") {
    const payload = data && typeof data === "object" && data.data && typeof data.data === "object" ? data.data : data
    if (!payload || typeof payload !== "object") return done(false, "备份文件无效")
    const list = BACKUP_KEYS.filter((k) => payload[k] !== undefined && payload[k] !== null)
    if (!list.length) return done(false, "备份无有效数据")
    let left = list.length
    let okCnt = 0
    for (let i = 0; i < list.length; i++) {
      setJson(list[i], payload[list[i]], (ok) => {
        if (ok) okCnt++
        if (--left <= 0) done(okCnt > 0, okCnt > 0 ? `已还原 ${okCnt} 项核心数据` : "还原写入失败")
      })
    }
    return
  }
  done(false, "未知同步类型")
}
