import vibrator from "@system.vibrator"
import brightness from "@system.brightness"
import sensor from "@system.sensor"
import battery from "@system.battery"
import prompt from "@system.prompt"
import {getSettingsSync, loadSettings} from "./storage"

let activeVibId = null
let vibCancelled = false
let savedBrightness = null
let savedBrightMode = null
let boostActive = false

// Eagerly hydrate settings in every page VM so haptic:false works across all 70 pages
loadSettings()

export function showToast(message) {
  try {
    prompt.showToast({
      message: String(message || ""),
      duration: 0
    })
  } catch (e) {
    // ignore on unsupported hosts
  }
}

export function vibrateShort(force) {
  const cfg = getSettingsSync()
  if (!force && cfg && cfg.haptic === false) return
  try {
    if (typeof vibrator.vibrate === "function") {
      vibrator.vibrate({mode: "short"})
      return
    }
    if (typeof vibrator.start === "function") {
      vibrator.start({duration: 28, interval: 10, count: 1})
    }
  } catch (e) {
    // ignore
  }
}

export function vibrateLong(force) {
  const cfg = getSettingsSync()
  if (!force && cfg && cfg.haptic === false) return
  try {
    if (typeof vibrator.vibrate === "function") {
      vibrator.vibrate({mode: "long"})
      return
    }
    if (typeof vibrator.start === "function") {
      vibrator.start({duration: 180, interval: 10, count: 1})
    }
  } catch (e) {
    // ignore
  }
}

export function startVibrationPattern(duration, interval, count, cb) {
  stopVibration()
  vibCancelled = false
  try {
    if (typeof vibrator.start === "function") {
      vibrator.start({
        duration: Math.max(10, Math.round(duration)),
        interval: Math.max(10, Math.round(interval)),
        count: Math.max(1, Math.round(count)),
        success(data) {
          const id = data && data.id !== undefined ? data.id : null
          if (vibCancelled) {
            if (id !== null && typeof vibrator.stop === "function") {
              try {
                vibrator.stop(id)
              } catch (e) {}
            }
            if (typeof cb === "function") cb(false, null)
            return
          }
          activeVibId = id
          if (typeof cb === "function") cb(true, activeVibId)
        },
        fail() {
          if (!vibCancelled) vibrateLong(true)
          if (typeof cb === "function") cb(false, null)
        }
      })
    } else {
      vibrateLong(true)
      if (typeof cb === "function") cb(false, null)
    }
  } catch (e) {
    if (typeof cb === "function") cb(false, null)
  }
}

export function stopVibration() {
  vibCancelled = true
  try {
    if (activeVibId !== null && typeof vibrator.stop === "function") {
      vibrator.stop(activeVibId)
    }
  } catch (e) {
    // ignore
  }
  activeVibId = null
}

export function boostScreenBrightness(keepOn, targetValue) {
  boostActive = true
  const applyTarget = () => {
    if (!boostActive) return
    try {
      if (typeof targetValue === "number" && typeof brightness.setValue === "function") {
        brightness.setValue({value: Math.max(1, Math.min(255, Math.round(targetValue)))})
      }
      if (keepOn && typeof brightness.setKeepScreenOn === "function") {
        brightness.setKeepScreenOn({keepScreenOn: true})
      }
    } catch (e) {}
  }
  try {
    if (keepOn && typeof brightness.setKeepScreenOn === "function") {
      brightness.setKeepScreenOn({keepScreenOn: true})
    }
    if (savedBrightMode === null && typeof brightness.getMode === "function") {
      try {
        brightness.getMode({
          success(d) {
            if (d && typeof d.mode === "number") savedBrightMode = d.mode
          }
        })
      } catch (e) {}
    }
    if (savedBrightness === null && typeof brightness.getValue === "function") {
      brightness.getValue({
        success(data) {
          if (savedBrightness === null && data && typeof data.value === "number") {
            savedBrightness = data.value
          }
          applyTarget()
        },
        fail() {
          applyTarget()
        }
      })
      return
    }
    applyTarget()
  } catch (e) {
    // ignore
  }
}

export function setKeepScreenOn(flag) {
  try {
    if (typeof brightness.setKeepScreenOn === "function") {
      brightness.setKeepScreenOn({keepScreenOn: !!flag})
    }
  } catch (e) {
    // ignore
  }
}

export function restoreScreenBrightness() {
  boostActive = false
  try {
    if (typeof brightness.setKeepScreenOn === "function") {
      brightness.setKeepScreenOn({keepScreenOn: false})
    }
    if (savedBrightness !== null && typeof brightness.setValue === "function") {
      brightness.setValue({value: savedBrightness})
    }
    if (savedBrightMode !== null && typeof brightness.setMode === "function") {
      try {
        brightness.setMode({mode: savedBrightMode})
      } catch (e) {}
    }
  } catch (e) {
    // ignore
  }
  savedBrightness = null
  savedBrightMode = null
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

export function getBatteryInfo(cb) {
  try {
    battery.getStatus({
      success(data) {
        const level = data && typeof data.level === "number" ? Math.round(data.level * 100) : 0
        if (typeof cb === "function") {
          cb({level, charging: !!(data && data.charging), supported: true})
        }
      },
      fail() {
        if (typeof cb === "function") cb({level: 0, charging: false, supported: false})
      }
    })
  } catch (e) {
    if (typeof cb === "function") cb({level: 0, charging: false, supported: false})
  }
}

export function triggerGC() {
  if (typeof global !== "undefined" && typeof global.runGC === "function") {
    try {
      global.runGC()
    } catch (e) {
      // ignore
    }
  }
}
