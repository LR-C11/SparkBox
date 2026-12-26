import vibrator from "@system.vibrator"
import brightness from "@system.brightness"
import battery from "@system.battery"
import prompt from "@system.prompt"
import {getSettingsSync} from "./storage"

export function showToast(message) {
  try {
    prompt.showToast({message: String(message || ""), duration: 1500})
  } catch (e) {}
}

export function isHapticEnabled(vm) {
  const g = typeof global !== "undefined" ? global : typeof globalThis !== "undefined" ? globalThis : null
  const appDef = (vm && vm.$app && vm.$app.$def) || (g && g.__sbAppDef) || null
  if (appDef && typeof appDef._sbHaptic === "boolean") return appDef._sbHaptic
  if (appDef && appDef._sbCache && appDef._sbCache.settings && (appDef._sbCache.settingsReady || appDef._sbCache.settingsDirty)) {
    return appDef._sbCache.settings.haptic !== false
  }
  if (g && typeof g._sbHaptic === "boolean") return g._sbHaptic
  const cfg = getSettingsSync()
  return !(cfg && cfg.haptic === false)
}

export function vibrateShort(force) {
  if (force !== true && !isHapticEnabled()) return
  try {
    if (typeof vibrator.vibrate === "function") return vibrator.vibrate({mode: "short"})
    if (typeof vibrator.start === "function") vibrator.start({duration: 28, interval: 10, count: 1})
  } catch (e) {}
}

export function vibrateLong(force) {
  if (force !== true && !isHapticEnabled()) return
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
