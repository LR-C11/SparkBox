import app from "@system.app"
import brightness from "@system.brightness"
import interconnect from "@system.interconnect"
import router from "@system.router"
import {getDeviceProfile, initDeviceProfile} from "./device"
import {setJson} from "./storage"
import {loadMapMeta, saveMapMeta, saveMapTileFromBase64, saveMapPackMeta, saveMapPin, saveMapTrack} from "./map-sync-store"

let conn = null
let preferStrPayload = false
let routeGuardAt = 0
let mapListener = null
const sessions = {}
const doneIds = []
const state = {connected: false, syncing: false, progress: 0, lastLabel: ""}

function markDone(k) {
  if (!k || doneIds.indexOf(k) >= 0) return
  doneIds.push(k)
  if (doneIds.length > 32) doneIds.shift()
}

function setAwake(on) {
  try {
    brightness.setKeepScreenOn({keepScreenOn: !!on})
  } catch (e) {}
}

function emitEvent(ev) {
  if (mapListener) {
    try {
      mapListener(ev)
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
    cap: "chunk_ack,habit,ebook,ebook_v2,eb_turbo,eb_fec,timetable,backup,fx,passbox,todo,flashcards,marquee,ai,album,map",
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

function isMapKind(k) {
  return k === "map_tile" || k === "map_pack" || k === "map_pin" || k === "map_gpx" || k === "map_loc" || k === "map_nav" || k === "map_search_res"
}

function applyMapPayload(kind, data, done) {
  if (kind === "map_tile") {
    const o = data && typeof data === "object" ? data : {}
    saveMapTileFromBase64(o, (ok, summary, uri) => {
      if (ok) emitEvent({kind: "map_tile", src: o.src || "amap", z: o.z, x: o.x, y: o.y, uri, summary})
      done(ok, summary)
    })
    return
  }
  if (kind === "map_pack") {
    saveMapPackMeta(data, (ok, summary) => {
      if (ok) emitEvent({kind: "map_pack", data, summary})
      done(ok, summary)
    })
    return
  }
  if (kind === "map_pin") {
    saveMapPin(data, (ok, summary) => {
      if (ok) emitEvent({kind: "map_pin", data, summary})
      done(ok, summary)
    })
    return
  }
  if (kind === "map_gpx") {
    saveMapTrack(data, (ok, summary) => {
      if (ok) emitEvent({kind: "map_gpx", data, summary})
      done(ok, summary)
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
        if (ok) emitEvent({kind: "map_loc", data: meta, summary: `已跳转到${String(o.name || "目标位置").slice(0, 14)}`})
        done(ok, ok ? "定位已更新" : "写入失败")
      })
    })
    return
  }
  if (kind === "map_nav") {
    const o = data && typeof data === "object" ? Object.assign({}, data) : null
    if (!o || isNaN(Number(o.destLat)) || isNaN(Number(o.destLon))) return done(false, "导航路线无效")
    if (o.phase !== "active") o.phase = "preview"
    setJson("map_nav", o, (ok) => {
      const cnt = Array.isArray(o.routes) && o.routes.length > 1 ? `(${o.routes.length}条路线)` : ""
      if (ok) emitEvent({kind: "map_nav", data: o, summary: `收到路线预览：${String(o.destName || "目的地").slice(0, 12)}${cnt}`})
      done(ok, ok ? "路线已保存到手表" : "写入失败")
    })
    return
  }
  if (kind === "map_search_res") {
    const items = Array.isArray(data) ? data : data && Array.isArray(data.items) ? data.items : []
    emitEvent({kind: "map_search_res", items, err: data && data.err ? String(data.err) : ""})
    done(true, `搜索到 ${items.length} 个地点`)
    return
  }
  done(false, "未知地图数据")
}

export function initMapInterconnect(listener) {
  if (typeof listener === "function") mapListener = listener
  initDeviceProfile()
  try {
    if (!conn) conn = interconnect.instance()
    if (!conn) return
    conn.onopen = function() {
      state.connected = true
      sendPacket(Object.assign({op: "hello"}, helloFields()))
      emitEvent({kind: "conn", connected: true})
    }
    conn.onclose = function() {
      state.connected = false
      emitEvent({kind: "conn", connected: false})
    }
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
      if (msg.op === "ping") {
        sendPacket(Object.assign({op: "pong"}, helloFields()))
        emitEvent({kind: "conn", connected: true})
        return
      }
      if (msg.op === "pong") {
        emitEvent({kind: "conn", connected: true})
        return
      }
      if (msg.op === "eb_init") return forwardToSync("pending_eb_init", msg)
      if (msg.op === "eb_toc" || msg.op === "eb_ch" || msg.op === "eb_fec" || msg.op === "eb_chk" || msg.op === "eb_done") {
        if (msg.tx) sendPacket({op: "eb_ack", tx: String(msg.tx), k: msg.op === "eb_toc" ? "toc" : String(msg.k || "ch"), c: Number(msg.c) || 0, ok: false, err: "no_sess"})
        return
      }
      if (msg.op === "push") {
        if (!isMapKind(msg.kind)) return forwardToSync("pending_ic_msg", msg)
        const dk = msg.id ? "p:" + String(msg.id) : ""
        if (dk && doneIds.indexOf(dk) >= 0) return sendPacket({op: "ack", id: msg.id || "", ok: true})
        applyMapPayload(msg.kind, msg.data, (ok) => {
          if (ok && dk) markDone(dk)
          sendPacket({op: "ack", id: msg.id || "", ok})
        })
        return
      }
      if (msg.op === "backup_req") return forwardToSync("pending_ic_msg", msg)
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
        const tx = String(msg.tx || "m")
        const k = String(msg.kind || "")
        if (!isMapKind(k) && !sessions[tx]) {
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
          sessions[tx] = {
            kind: k || "map_tile",
            parts: new Array(tot),
            recv: 0,
            tot,
            ext: String(msg.ext || "jpg").slice(0, 8),
            src: msg.src ? String(msg.src).slice(0, 12) : "amap",
            z: msg.z !== undefined ? Number(msg.z) : 0,
            x: msg.x !== undefined ? Number(msg.x) : -1,
            y: msg.y !== undefined ? Number(msg.y) : -1,
            committing: false,
            ts: Date.now()
          }
        }
        const s = sessions[tx]
        if (s.committing) return
        if (seq === 0) {
          if (msg.ext) s.ext = String(msg.ext).slice(0, 8)
          if (msg.src) s.src = String(msg.src).slice(0, 12)
          if (msg.z !== undefined) s.z = Number(msg.z)
          if (msg.x !== undefined) s.x = Number(msg.x)
          if (msg.y !== undefined) s.y = Number(msg.y)
        }
        s.ts = Date.now()
        if (s.parts[seq] === undefined) {
          s.parts[seq] = String(msg.body || "")
          s.recv++
        }
        state.syncing = true
        state.progress = Math.min(99, Math.round((s.recv / tot) * 100))
        if (s.recv < tot) {
          if (!msg.q) sendPacket({op: "chunk_ack", tx, seq})
          else if (msg.f || seq === tot - 1) sendPacket({op: "chunk_ack", tx, seq, miss: findMiss(s.parts, tot)})
          return
        }
        s.committing = true
        const full = s.parts.join("")
        let parsed = null
        if (s.kind === "map_tile") {
          parsed = {b64: full, ext: s.ext, src: s.src, z: s.z, x: s.x, y: s.y}
        } else {
          try {
            parsed = JSON.parse(full)
          } catch (e) {
            delete sessions[tx]
            setAwake(false)
            state.syncing = false
            sendPacket({op: "ack", tx, ok: false})
            return
          }
        }
        applyMapPayload(s.kind, parsed, (ok) => {
          if (ok) markDone("tx:" + tx)
          delete sessions[tx]
          setAwake(false)
          state.syncing = false
          state.progress = ok ? 100 : 0
          sendPacket({op: "ack", tx, ok})
        })
      }
    }
  } catch (e) {}
}

export function clearMapInterconnectListener() {
  mapListener = null
}

export function isMapPluginConnected() {
  return !!state.connected
}

export function probeMapConnection(cb) {
  initMapInterconnect()
  return sendPacket(Object.assign({op: "ping"}, helloFields()), cb)
}

export function requestMapTileFromPlugin(src, z, x, y, cb) {
  initMapInterconnect()
  return sendPacket(
    {op: "pull", kind: "map_tile", src: String(src || "amap"), z: Math.round(Number(z) || 14), x: Math.round(Number(x) || 0), y: Math.round(Number(y) || 0)},
    cb
  )
}

export function exportMapGpsToPlugin(lat, lon, acc, cb) {
  initMapInterconnect()
  return sendPacket({op: "map_gps", lat: Number(Number(lat).toFixed(6)), lon: Number(Number(lon).toFixed(6)), acc: Math.round(Number(acc) || 0)}, cb)
}

export function requestMapSearchFromPlugin(query, cb) {
  initMapInterconnect()
  return sendPacket({op: "pull", kind: "map_search", q: String(query || "").trim().slice(0, 40)}, cb)
}

export function requestMapRouteFromPlugin(fromLat, fromLon, toLat, toLon, mode, destName, cb) {
  initMapInterconnect()
  return sendPacket(
    {
      op: "pull",
      kind: "map_route",
      fromLat: Number(Number(fromLat).toFixed(6)),
      fromLon: Number(Number(fromLon).toFixed(6)),
      toLat: Number(Number(toLat).toFixed(6)),
      toLon: Number(Number(toLon).toFixed(6)),
      mode: String(mode || "foot"),
      name: String(destName || "目的地").trim().slice(0, 20)
    },
    cb
  )
}
