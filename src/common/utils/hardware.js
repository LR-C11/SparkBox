import vibrator from "@system.vibrator"
import brightness from "@system.brightness"
import sensor from "@system.sensor"
import {showToast, isHapticEnabled, vibrateShort, vibrateLong, setKeepScreenOn, getBatteryInfo, triggerGC} from "./hw-core"

export {showToast, isHapticEnabled, vibrateShort, vibrateLong, setKeepScreenOn, getBatteryInfo, triggerGC}

let activeVibId = null
let vibTimer = null
let vibGen = 0
let savedBrightness = null
let boostActive = false
let boostTimer = null

function fireVibBeat(mode, durMs) {
  if (mode === "l") vibrateLong(true)
  else if (mode === "s") vibrateShort(true)
  else if (typeof vibrator.start === "function") {
    try { vibrator.start({duration: Math.max(20, Math.round(durMs || 80)), interval: 10, count: 1}) } catch (e) {}
  }
}

/**
 * Reliable multi-pulse vibration sequencer across ALL Xiaomi Vela 3.x & 4.0 devices.
 * Uses standard @system.vibrator.vibrate({mode: "short" | "long"}) driven by a JS timer chain
 * because vibrator.start() is absent or single-shot on many Vela watches & bands.
 * @param {Array<[string, number]>} steps - Array of [mode ("s"|"l"|""), waitMsAfterBeat]
 * @param {number} repeat - Number of full sequence cycles
 * @param {Function} onDone - Called when sequence finishes naturally (not on manual stop)
 */
export function startVibrationSequence(steps, repeat, onDone) {
  stopVibration()
  const seq = Array.isArray(steps) && steps.length > 0 ? steps : [["l", 500]]
  const reps = Math.max(1, Math.round(Number(repeat) || 1))
  const total = seq.length * reps
  const gen = ++vibGen
  let idx = 0

  const tick = () => {
    if (gen !== vibGen) return
    if (idx >= total) {
      vibTimer = null
      if (typeof onDone === "function") onDone()
      return
    }
    const item = seq[idx % seq.length]
    const mode = Array.isArray(item) ? item[0] : "s"
    const waitMs = Math.max(110, Math.round(Number(Array.isArray(item) ? item[1] : item) || 300))
    idx++
    if (mode) fireVibBeat(mode, waitMs)
    vibTimer = setTimeout(tick, waitMs)
  }
  tick()
  return true
}

export function startVibrationPattern(duration, interval, count, cb) {
  const d = Math.max(20, Math.round(Number(duration) || 100))
  const iv = Math.max(40, Math.round(Number(interval) || 200))
  const c = Math.max(1, Math.round(Number(count) || 1))
  const mode = d >= 200 ? "l" : "s"
  const period = Math.max(130, d + iv)
  startVibrationSequence([[mode, period]], c, () => {
    if (typeof cb === "function") cb(true, null)
  })
}

export function stopVibration() {
  vibGen++
  if (vibTimer) {
    clearTimeout(vibTimer)
    vibTimer = null
  }
  try {
    if (activeVibId !== null && typeof vibrator.stop === "function") {
      vibrator.stop(activeVibId)
    }
  } catch (e) {
    // ignore
  }
  activeVibId = null
}

function noop() {}

export function boostScreenBrightness(keepOn, targetValue) {
  boostActive = true
  if (boostTimer) {
    clearTimeout(boostTimer)
    boostTimer = null
  }
  const applyTarget = () => {
    if (!boostActive) return
    try {
      if (typeof targetValue === "number" && typeof brightness.setValue === "function") {
        brightness.setValue({value: Math.max(1, Math.min(240, Math.round(targetValue))), success: noop, fail: noop})
      }
    } catch (e) {}
  }
  // Defer brightness IPC past Vela page transition to avoid UI-thread deadlock on wearables
  boostTimer = setTimeout(() => {
    boostTimer = null
    if (!boostActive) return
    try {
      if (keepOn && typeof brightness.setKeepScreenOn === "function") {
        brightness.setKeepScreenOn({keepScreenOn: true, success: noop, fail: noop})
      }
      if (savedBrightness === null && typeof brightness.getValue === "function") {
        brightness.getValue({
          success(data) {
            if (!boostActive) return
            if (savedBrightness === null && data && typeof data.value === "number") savedBrightness = data.value
            applyTarget()
          },
          fail() {
            if (!boostActive) return
            applyTarget()
          }
        })
        return
      }
      applyTarget()
    } catch (e) {}
  }, 150)
}

export function restoreScreenBrightness() {
  boostActive = false
  if (boostTimer) {
    clearTimeout(boostTimer)
    boostTimer = null
  }
  try {
    if (typeof brightness.setKeepScreenOn === "function") {
      brightness.setKeepScreenOn({keepScreenOn: false, success: noop, fail: noop})
    }
    if (savedBrightness !== null && typeof brightness.setValue === "function") {
      brightness.setValue({value: savedBrightness, success: noop, fail: noop})
    }
  } catch (e) {}
  savedBrightness = null
}

export function subscribeAccel(interval, onData, onFail) {
  try {
    if (typeof sensor.subscribeAccelerometer === "function") {
      sensor.subscribeAccelerometer({
        interval: interval || "ui",
        callback(ret) {
          if (typeof onData === "function") onData(ret)
        },
        fail(msg, code) {
          if (typeof onFail === "function") onFail(msg, code)
        }
      })
      return true
    }
  } catch (e) {
    // fallback
  }
  if (typeof onFail === "function") onFail("sensor unsupported", 1000)
  return false
}

export function unsubscribeAccel() {
  try {
    if (typeof sensor.unsubscribeAccelerometer === "function") {
      sensor.unsubscribeAccelerometer()
    }
  } catch (e) {
    // ignore
  }
}

export function subscribeCompass(onData, onFail) {
  try {
    if (typeof sensor.subscribeCompass === "function") {
      sensor.subscribeCompass({
        callback(ret) {
          if (typeof onData === "function") onData(ret)
        },
        fail(msg, code) {
          if (typeof onFail === "function") onFail(msg, code)
        }
      })
      return true
    }
  } catch (e) {
    // fallback
  }
  if (typeof onFail === "function") onFail("compass unsupported", 1000)
  return false
}

export function unsubscribeCompass() {
  try {
    if (typeof sensor.unsubscribeCompass === "function") {
      sensor.unsubscribeCompass()
    }
  } catch (e) {
    // ignore
  }
}

export function subscribePressure(onData, onFail) {
  try {
    if (typeof sensor.subscribePressure === "function") {
      sensor.subscribePressure({
        callback(ret) {
          if (typeof onData === "function") onData(ret)
        },
        fail(msg, code) {
          if (typeof onFail === "function") onFail(msg, code)
        }
      })
      return true
    }
  } catch (e) {
    // fallback
  }
  if (typeof onFail === "function") onFail("pressure unsupported", 1000)
  return false
}

export function unsubscribePressure() {
  try {
    if (typeof sensor.unsubscribePressure === "function") {
      sensor.unsubscribePressure()
    }
  } catch (e) {
    // ignore
  }
}
