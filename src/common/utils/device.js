import device from "@system.device"

/**
 * Known Xiaomi Vela wearable physical PPI lookup for calibrated Ruler & layout tuning.
 * Falls back cleanly to screenDensity * 160 or 326 PPI if unknown.
 */
const DEVICE_PPI_HINTS = [
  {match: "band 10 pro", ppi: 336},
  {match: "band 9 pro", ppi: 336},
  {match: "band 10", ppi: 326},
  {match: "band 9", ppi: 326},
  {match: "band 8 pro", ppi: 336},
  {match: "band 8", ppi: 326},
  {match: "watch s4", ppi: 326},
  {match: "watch s3", ppi: 326},
  {match: "watch h1", ppi: 326},
  {match: "redmi watch 5", ppi: 324},
  {match: "redmi watch 4", ppi: 390}
]

const state = {
  ready: false,
  info: {
    brand: "Xiaomi",
    manufacturer: "Xiaomi",
    model: "Vela Wearable",
    product: "vela",
    osType: "Vela",
    osVersionName: "HyperOS",
    osVersionCode: 1,
    platformVersionName: "1.0",
    platformVersionCode: 1000,
    APILevel: 2,
    screenWidth: 336,
    screenHeight: 480,
    screenDensity: 2,
    screenShape: "rect",
    deviceType: "watch",
    language: "zh",
    region: "CN"
  },
  shape: "rect", // "pill" | "rect" | "circle"
  ppi: 336
}

function classifyShape(info) {
  const raw = String(info.screenShape || "").toLowerCase()
  const w = Number(info.screenWidth) || 336
  const h = Number(info.screenHeight) || 480
  if (raw === "circle") return "circle"
  if (raw === "pill-shaped" || raw === "pill") return "pill"
  if (raw === "rect" || raw === "square") {
    if (w <= 240 && h >= 380) return "pill"
    return "rect"
  }
  const ratio = w / h
  if (Math.abs(ratio - 1) < 0.08 && w >= 400) return "circle"
  if (ratio < 0.52) return "pill"
  return "rect"
}

function estimatePpi(info) {
  const modelStr = `${info.model || ""} ${info.product || ""}`.toLowerCase()
  for (let i = 0; i < DEVICE_PPI_HINTS.length; i++) {
    if (modelStr.indexOf(DEVICE_PPI_HINTS[i].match) >= 0) {
      return DEVICE_PPI_HINTS[i].ppi
    }
  }
  const density = Number(info.screenDensity)
  if (density && density > 0.5 && density < 6) {
    return Math.round(density * 160)
  }
  return 326
}

let initInFlight = false
const readyQueue = []

function flushReadyQueue() {
  const prof = getDeviceProfile()
  while (readyQueue.length > 0) {
    const fn = readyQueue.shift()
    try {
      fn(prof)
    } catch (e) {}
  }
}

export function initDeviceProfile(cb) {
  if (state.ready) {
    if (typeof cb === "function") cb(getDeviceProfile())
    return
  }
  if (typeof cb === "function") readyQueue.push(cb)
  if (initInFlight) return
  initInFlight = true
  try {
    device.getInfo({
      success(ret) {
        if (ret && typeof ret === "object") {
          state.info = Object.assign({}, state.info, ret)
        }
        state.shape = classifyShape(state.info)
        state.ppi = estimatePpi(state.info)
        state.ready = true
        initInFlight = false
        flushReadyQueue()
      },
      fail() {
        state.ready = true
        initInFlight = false
        flushReadyQueue()
      }
    })
  } catch (e) {
    state.ready = true
    initInFlight = false
    flushReadyQueue()
  }
}

export function getDeviceProfile() {
  const w = Number(state.info.screenWidth) || 336
  const h = Number(state.info.screenHeight) || 480
  const shape = state.shape
  const isPill = shape === "pill"
  const isCircle = shape === "circle"
  const isRect = shape === "rect"
  const qrSize = isPill ? Math.max(136, w - 36) : isCircle ? 236 : Math.min(248, w - 76)
  const pxPerCm = (state.ppi / 2.54)
  return {
    ready: state.ready,
    info: state.info,
    shape,
    isPill,
    isCircle,
    isRect,
    width: w,
    height: h,
    ppi: state.ppi,
    pxPerCm,
    qrSize,
    columns: isPill ? 1 : 2
  }
}

export function getStorageInfo(cb) {
  const result = {total: 0, available: 0, supported: false}
  let done = 0
  function finish() {
    done++
    if (done >= 2 && typeof cb === "function") {
      cb(result)
    }
  }
  try {
    if (typeof device.getTotalStorage === "function") {
      device.getTotalStorage({
        success(d) {
          result.total = Number(d && d.totalStorage) || 0
          result.supported = true
          finish()
        },
        fail() {
          finish()
        }
      })
    } else {
      finish()
    }
  } catch (e) {
    finish()
  }
  try {
    if (typeof device.getAvailableStorage === "function") {
      device.getAvailableStorage({
        success(d) {
          result.available = Number(d && d.availableStorage) || 0
          result.supported = true
          finish()
        },
        fail() {
          finish()
        }
      })
    } else {
      finish()
    }
  } catch (e) {
    finish()
  }
}

export function formatBytes(bytes) {
  const n = Number(bytes) || 0
  if (n <= 0) return "0 B"
  if (n < 1024) return `${n} B`
  if (n < 1048576) return `${(n / 1024).toFixed(1)} KB`
  if (n < 1073741824) return `${(n / 1048576).toFixed(2)} MB`
  return `${(n / 1073741824).toFixed(2)} GB`
}

export function formatClock(dateObj) {
  const d = dateObj || new Date()
  const hh = d.getHours()
  const mm = d.getMinutes()
  return `${hh < 10 ? "0" + hh : hh}:${mm < 10 ? "0" + mm : mm}`
}
