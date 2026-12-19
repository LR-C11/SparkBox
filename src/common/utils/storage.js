import storage from "@system.storage"

const PREFIX = "sb_v1_"
const memCache = {}

export const DEFAULT_SETTINGS = {
  haptic: true,
  showRecent: true,
  accentColor: "#0d6eff",
  pinnedTools: ["calc", "flashlight", "qrcode", "calendar", "notes", "muyu"],
  hiddenTools: [],
  birthYear: 2000,
  birthMonth: 1,
  lifeSpan: 80,
  waterGoal: 2000,
  rulerScale: 1.0,
  zodiacIndex: 0,
  weatherSyncMode: "plugin",
  newsSyncMode: "plugin",
  stockSyncMode: "plugin",
  fetchCity: "北京",
  fetchWeatherDays: 7,
  fetchStocks: "01810.HK,000001.SH,399001.SZ",
  onboardingVer: 0
}

let cachedSettings = Object.assign({}, DEFAULT_SETTINGS)

export function getRaw(key, fallback, cb) {
  const fullKey = PREFIX + key
  const done = (v) => { if (typeof cb === "function") cb(v) }
  const onFail = () => done(Object.prototype.hasOwnProperty.call(memCache, fullKey) ? memCache[fullKey] : fallback)
  try {
    storage.get({
      key: fullKey,
      default: "",
      success(data) {
        if (data === "" || data === undefined || data === null) {
          delete memCache[fullKey]
          done(fallback)
          return
        }
        memCache[fullKey] = data
        done(data)
      },
      fail: onFail
    })
  } catch (e) {
    onFail()
  }
}

export function setRaw(key, value, cb) {
  const fullKey = PREFIX + key
  const str = value === undefined || value === null ? "" : String(value)
  const done = (ok) => { if (typeof cb === "function") cb(ok) }
  try {
    storage.set({
      key: fullKey,
      value: str,
      success() {
        memCache[fullKey] = str
        done(true)
      },
      fail() { done(false) }
    })
  } catch (e) {
    done(false)
  }
}

export function getJson(key, fallback, cb) {
  getRaw(key, null, (raw) => {
    const done = (v) => { if (typeof cb === "function") cb(v) }
    if (!raw) return done(cloneFallback(fallback))
    try {
      done(JSON.parse(raw))
    } catch (e) {
      done(cloneFallback(fallback))
    }
  })
}

export function setJson(key, obj, cb) {
  try {
    setRaw(key, JSON.stringify(obj), cb)
  } catch (e) {
    if (typeof cb === "function") cb(false)
  }
}

export function removeKey(key, cb) {
  const fullKey = PREFIX + key
  delete memCache[fullKey]
  const done = (ok) => { if (typeof cb === "function") cb(ok) }
  try {
    storage.delete({key: fullKey, success() { done(true) }, fail() { done(false) }})
  } catch (e) {
    done(false)
  }
}

export function clearAllStorage(cb) {
  const keys = Object.keys(memCache)
  for (let i = 0; i < keys.length; i++) delete memCache[keys[i]]
  cachedSettings = Object.assign({}, DEFAULT_SETTINGS)
  const done = (ok) => { if (typeof cb === "function") cb(ok) }
  try {
    storage.clear({success() { done(true) }, fail() { done(false) }})
  } catch (e) {
    done(false)
  }
}

let settingsLoaded = false
let settingsSaving = false
let pendingPatch = null
let pendingCbs = []

export function loadSettings(cb) {
  getJson("settings", DEFAULT_SETTINGS, (data) => {
    cachedSettings = Object.assign({}, DEFAULT_SETTINGS, data || {}, pendingPatch || {})
    if (!Array.isArray(cachedSettings.pinnedTools)) {
      cachedSettings.pinnedTools = DEFAULT_SETTINGS.pinnedTools.slice()
    }
    if (!Array.isArray(cachedSettings.hiddenTools)) {
      cachedSettings.hiddenTools = []
    }
    settingsLoaded = true
    if (typeof cb === "function") cb(cachedSettings)
  })
}

export function getSettingsSync() {
  return cachedSettings
}

function flushSettingsQueue() {
  if (settingsSaving || !pendingPatch) return
  settingsSaving = true
  const patch = pendingPatch
  const cbs = pendingCbs
  pendingPatch = null
  pendingCbs = []
  getJson("settings", DEFAULT_SETTINGS, (base) => {
    const next = Object.assign({}, DEFAULT_SETTINGS, base || {}, patch)
    if (!Array.isArray(next.pinnedTools)) next.pinnedTools = DEFAULT_SETTINGS.pinnedTools.slice()
    if (!Array.isArray(next.hiddenTools)) next.hiddenTools = []
    cachedSettings = next
    settingsLoaded = true
    setJson("settings", next, (ok) => {
      settingsSaving = false
      for (let i = 0; i < cbs.length; i++) {
        try { cbs[i](ok, next) } catch (e) {}
      }
      if (pendingPatch) flushSettingsQueue()
    })
  })
}

export function saveSettings(patch, cb) {
  const p = patch && typeof patch === "object" ? patch : {}
  cachedSettings = Object.assign({}, cachedSettings, p)
  pendingPatch = Object.assign({}, pendingPatch || {}, p)
  if (typeof cb === "function") pendingCbs.push(cb)
  flushSettingsQueue()
  return cachedSettings
}

export function recordRecentTool(toolId, cb) {
  if (!toolId) return
  loadSettings((cfg) => {
    if (cfg && cfg.showRecent === false) {
      if (typeof cb === "function") cb(false)
      return
    }
    getJson("recent_tools", [], (arr) => {
      const list = Array.isArray(arr) ? arr.filter((x) => x && x !== toolId) : []
      list.unshift(String(toolId))
      setJson("recent_tools", list.slice(0, 12), cb)
    })
  })
}

function cloneFallback(val) {
  if (val === null || val === undefined || typeof val !== "object") return val
  try {
    return JSON.parse(JSON.stringify(val))
  } catch (e) {
    return val
  }
}
