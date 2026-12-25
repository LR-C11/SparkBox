import app from "@system.app"
import brightness from "@system.brightness"
import interconnect from "@system.interconnect"
import router from "@system.router"
import {getDeviceProfile, initDeviceProfile} from "./device"
import {setJson} from "./storage"
import {handleEbookMessage} from "./ebook-sync"

let conn = null
let awakeTimer = null
let lastLiveWriteAt = 0
let lastLivePhase = ""
let preferStrPayload = false
let routeGuardAt = 0
const listeners = []
const state = {phase: "idle", label: "", subLabel: "", itemName: "", progress: 0}

export function cancelAwakeTimer() {
  if (awakeTimer) {
    clearTimeout(awakeTimer)
    awakeTimer = null
  }
}

function setAwake(on) {
  cancelAwakeTimer()
  try {
    brightness.setKeepScreenOn({keepScreenOn: !!on})
  } catch (e) {}
  if (on) {
    awakeTimer = setTimeout(() => {
      awakeTimer = null
      try {
        brightness.setKeepScreenOn({keepScreenOn: false})
      } catch (e) {}
    }, 45000)
  }
}

function sendPacket(payload) {
  if (!conn || typeof conn.send !== "function") return
  const msg = Object.assign({v: 1, ts: Date.now()}, payload || {})
  const sendObj = (useStr, fb) => {
    try {
      conn.send({
        data: useStr ? JSON.stringify(msg) : msg,
        success() {
          preferStrPayload = useStr
        },
        fail() {
          if (fb) sendObj(!useStr, false)
        }
      })
    } catch (e) {
      if (fb) sendObj(!useStr, false)
    }
  }
  sendObj(preferStrPayload, true)
}

function setUi(phase, label, sub, prog, item) {
  state.phase = phase
  state.label = label
  if (sub !== undefined) state.subLabel = sub
  if (prog !== undefined) state.progress = prog
  if (item !== undefined) state.itemName = item
  const now = Date.now()
  if (phase !== "syncing" || lastLivePhase !== "syncing" || now - lastLiveWriteAt >= 2500) {
    lastLivePhase = phase
    lastLiveWriteAt = now
    try {
      setJson("sync_live_meta", {phase, label, sub: state.subLabel, prog: state.progress, item: state.itemName, ts: now})
    } catch (e) {}
  }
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

function forwardToSync(msg) {
  if (Date.now() - routeGuardAt < 1800) return
  routeGuardAt = Date.now()
  setJson("pending_ic_msg", {msg, ts: Date.now()}, () => {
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
      if (msg.op === "ping") {
        sendPacket(Object.assign({op: "pong"}, helloFields()))
        return
      }
      if (msg.op === "pong") return
      if (handleEbookMessage(msg, {sendPacket, setAwake, setUi})) return
      if (msg.op === "push" || msg.op === "backup_req" || (msg.op === "chunk" && Number(msg.seq) === 0)) {
        forwardToSync(msg)
      }
    }
  } catch (e) {}
}

export function subscribeSyncState(fn) {
  initInterconnect()
  if (typeof fn !== "function") return function() {}
  listeners.push(fn)
  fn(Object.assign({}, state))
  return function() {
    const idx = listeners.indexOf(fn)
    if (idx >= 0) listeners.splice(idx, 1)
  }
}
