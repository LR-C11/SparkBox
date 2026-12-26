import app from "@system.app"
import device from "@system.device"

const PPI_HINTS = "band 11:326,band 10 pro:336,band 9 pro:336,band 10:326,band 9:326,band 8 pro:336,band 8:326,watch s5:326,watch s4:326,watch s3:326,watch h1:326,redmi watch 6:324,redmi watch 5:324,redmi watch 4:390"

const state = {
  ready: false,
  info: {brand: "Xiaomi", manufacturer: "Xiaomi", model: "Vela Wearable", product: "vela", osType: "Vela", osVersionName: "HyperOS", osVersionCode: 1, platformVersionName: "1.0", platformVersionCode: 1000, APILevel: 2, screenWidth: 336, screenHeight: 480, screenDensity: 2, screenShape: "rect", deviceType: "watch", language: "zh", region: "CN"},
  shape: "rect",
  ppi: 336
}

function classifyShape(info) {
  const raw = String(info.screenShape || "").toLowerCase(), w = Number(info.screenWidth) || 336, h = Number(info.screenHeight) || 480
  if (raw === "circle") return "circle"
  if (raw === "pill-shaped" || raw === "pill") return "pill"
  if (raw === "rect" || raw === "square") return w <= 240 && h >= 380 ? "pill" : "rect"
  const r = w / h
  return Math.abs(r - 1) < 0.08 && w >= 400 ? "circle" : r < 0.52 ? "pill" : "rect"
}

function estimatePpi(info) {
  const s = `${info.model || ""} ${info.product || ""}`.toLowerCase(), arr = PPI_HINTS.split(",")
  for (let i = 0; i < arr.length; i++) {
    const kv = arr[i].split(":")
    if (s.indexOf(kv[0]) >= 0) return Number(kv[1])
  }
  const d = Number(info.screenDensity)
  return d && d > 0.5 && d < 6 ? Math.round(d * 160) : 326
}

let inFlight = 0
const q = []
function flush() {
  const p = getDeviceProfile()
  while (q.length) try { q.shift()(p) } catch (e) {}
}

export function initDeviceProfile(cb) {
  if (state.ready) return cb && cb(getDeviceProfile())
  if (typeof cb === "function") q.push(cb)
  if (inFlight) return
  inFlight = 1
  const end = () => { state.ready = true; inFlight = 0; flush() }
  try {
    device.getInfo({
      success(ret) {
        if (ret && typeof ret === "object") state.info = Object.assign({}, state.info, ret)
        state.shape = classifyShape(state.info)
        state.ppi = estimatePpi(state.info)
        end()
      },
      fail: end
    })
  } catch (e) { end() }
}

export function getDeviceProfile() {
  const w = Number(state.info.screenWidth) || 336, h = Number(state.info.screenHeight) || 480, shape = state.shape
  const isPill = shape === "pill", isCircle = shape === "circle"
  return {
    ready: state.ready, info: state.info, shape, isPill, isCircle, isRect: shape === "rect",
    width: w, height: h, ppi: state.ppi, pxPerCm: state.ppi / 2.54,
    qrSize: isPill ? Math.max(136, w - 36) : isCircle ? 236 : Math.min(248, w - 76),
    columns: isPill ? 1 : 2
  }
}

function canIUseQuery(q) {
  try {
    if (app && typeof app.canIUse === "function") {
      const r = app.canIUse(q)
      if (typeof r === "boolean") return r
    }
  } catch (e) {}
  return null
}

function modelText() {
  return `${state.info.model || ""} ${state.info.product || ""}`.toLowerCase()
}

export function supportsDirectFetch() {
  const r = canIUseQuery("@system.fetch.fetch")
  if (r === false) return false
  const s = modelText()
  if (/\bband\s*(9|10)\b/.test(s)) return false
  return true
}

export function supportsBattery() {
  const r = canIUseQuery("@system.battery.getStatus")
  if (r === false) return false
  if (/\bband\s*9\b/.test(modelText())) return false
  return true
}

export function supportsCompass() {
  const r = canIUseQuery("@system.sensor.subscribeCompass")
  if (r === false) return false
  if (/\bband\s*(9|10)\b/.test(modelText())) return false
  return true
}

export function formatClock(dateObj) {
  const d = dateObj || new Date(), hh = d.getHours(), mm = d.getMinutes()
  return `${hh < 10 ? "0" + hh : hh}:${mm < 10 ? "0" + mm : mm}`
}
