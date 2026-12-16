import vibrator from "@system.vibrator"
import brightness from "@system.brightness"
import battery from "@system.battery"
import prompt from "@system.prompt"
import {getSettingsSync} from "./storage"

export function showToast(message) {
  try {
    prompt.showToast({message: String(message || ""), duration: 0})
  } catch (e) {}
}

export function vibrateShort(force) {
  const cfg = getSettingsSync()
  if (!force && cfg && cfg.haptic === false) return
  try {
    if (typeof vibrator.vibrate === "function") return vibrator.vibrate({mode: "short"})
    if (typeof vibrator.start === "function") vibrator.start({duration: 28, interval: 10, count: 1})
  } catch (e) {}
}

export function vibrateLong(force) {
  const cfg = getSettingsSync()
  if (!force && cfg && cfg.haptic === false) return
  try {
    if (typeof vibrator.vibrate === "function") return vibrator.vibrate({mode: "long"})
    if (typeof vibrator.start === "function") vibrator.start({duration: 180, interval: 10, count: 1})
  } catch (e) {}
}

export function getBatteryInfo(cb) {
  try {
    battery.getStatus({
      success(data) {
        const level = data && typeof data.level === "number" ? Math.round(data.level * 100) : 0
        if (typeof cb === "function") cb({level, charging: !!(data && data.charging), supported: true})
      },
      fail() {
        if (typeof cb === "function") cb({level: 0, charging: false, supported: false})
      }
    })
  } catch (e) {
    if (typeof cb === "function") cb({level: 0, charging: false, supported: false})
  }
}

export function setKeepScreenOn(flag) {
  try {
    if (typeof brightness.setKeepScreenOn === "function") {
      brightness.setKeepScreenOn({keepScreenOn: !!flag, success() {}, fail() {}})
    }
  } catch (e) {}
}

let _lastGcAt = 0
let _gcTimer = null

export function triggerGC(immediate) {
  if (typeof global === "undefined" || typeof global.runGC !== "function") return
  const now = Date.now()
  if (immediate) {
    _lastGcAt = now
    try {
      global.runGC()
    } catch (e) {}
    return
  }
  if (now - _lastGcAt < 10000 || _gcTimer) return
  // Defer GC past the 60Hz page-exit slide animation so back-swipes never hitch
  _gcTimer = setTimeout(() => {
    _gcTimer = null
    _lastGcAt = Date.now()
    try {
      global.runGC()
    } catch (e) {}
  }, 450)
}
