import storage from "@system.storage"

const PREFIX = "sb_v1_"
const memCache = {}

export const DEFAULT_SETTINGS = {
  haptic: true, showRecent: true, showCollab: true, accentColor: "#0d6eff",
  pinnedTools: ["pight", "ebook", "calc", "flashlight", "qrcode", "calendar", "notes", "muyu"],
  hiddenTools: [], birthYear: 2000, birthMonth: 1, lifeSpan: 80, waterGoal: 2000,
  rulerScale: 1.0, zodiacIndex: 0, weatherSyncMode: "plugin", newsSyncMode: "plugin", stockSyncMode: "plugin",
  fetchCity: "北京", fetchWeatherDays: 7, fetchStocks: "01810.HK,000001.SH,399001.SZ", onboardingVer: 0
}

let cachedSettings = Object.assign({}, DEFAULT_SETTINGS), settingsSaving = 0, pendingPatch = null, pendingCbs = []

function sharedBox() {
  if (typeof global !== "undefined") return global.__sbAppDef || global
  if (typeof globalThis !== "undefined") return globalThis.__sbAppDef || globalThis
  return null
}

function syncSharedSettings(cfg) {
  if (!cfg || typeof cfg !== "object") return
  cachedSettings = cfg
  const b = sharedBox()
  if (!b) return
  b._sbSettings = cfg
  b._sbHaptic = cfg.haptic !== false
  if (b._sbCache && typeof b._sbCache === "object") {
    b._sbCache.settings = cfg
    b._sbCache.settingsReady = true
  }
  if (typeof global !== "undefined") {
    global._sbSettings = cfg
    global._sbHaptic = cfg.haptic !== false
  }
}

function cloneFb(v) {
  if (!v || typeof v !== "object") return v
  try { return JSON.parse(JSON.stringify(v)) } catch (e) { return v }
}

export function getRaw(key, fb, cb) {
  const k = PREFIX + key, done = (v) => cb && cb(v)
  const onFail = () => done(Object.prototype.hasOwnProperty.call(memCache, k) ? memCache[k] : fb)
  try {
    storage.get({
      key: k, default: "",
      success(d) { if (d === "" || d === undefined || d === null) { delete memCache[k]; return done(fb) } memCache[k] = d; done(d) },
      fail: onFail
    })
  } catch (e) { onFail() }
}

export function setRaw(key, val, cb) {
  const k = PREFIX + key, s = val === undefined || val === null ? "" : String(val)
  try { storage.set({key: k, value: s, success() { memCache[k] = s; cb && cb(true) }, fail() { cb && cb(false) }}) }
  catch (e) { cb && cb(false) }
}

export function getJson(key, fb, cb) {
  getRaw(key, null, (raw) => {
    if (!raw) return cb && cb(cloneFb(fb))
    try { cb && cb(JSON.parse(raw)) } catch (e) { cb && cb(cloneFb(fb)) }
  })
}

export function setJson(key, obj, cb) {
  try { setRaw(key, JSON.stringify(obj), cb) } catch (e) { cb && cb(false) }
}

export function removeKey(key, cb) {
  const k = PREFIX + key
  delete memCache[k]
  try { storage.delete({key: k, success() { cb && cb(true) }, fail() { cb && cb(false) }}) } catch (e) { cb && cb(false) }
}

export function clearAllStorage(cb) {
  Object.keys(memCache).forEach((k) => delete memCache[k])
  syncSharedSettings(Object.assign({}, DEFAULT_SETTINGS))
  try { storage.clear({success() { cb && cb(true) }, fail() { cb && cb(false) }}) } catch (e) { cb && cb(false) }
}

function normSettings(raw, patch) {
  const n = Object.assign({}, DEFAULT_SETTINGS, raw || {}, patch || {})
  if (!Array.isArray(n.pinnedTools)) n.pinnedTools = DEFAULT_SETTINGS.pinnedTools.slice()
  if (!Array.isArray(n.hiddenTools)) n.hiddenTools = []
  return n
}

export function loadSettings(cb) {
  getJson("settings", DEFAULT_SETTINGS, (d) => {
    const next = normSettings(d, pendingPatch)
    syncSharedSettings(next)
    cb && cb(next)
  })
}

export function getSettingsSync() {
  const b = sharedBox()
  if (b && b._sbCache && b._sbCache.settings && (b._sbCache.settingsReady || b._sbCache.settingsDirty)) {
    return b._sbCache.settings
  }
  if (b && b._sbSettings && typeof b._sbSettings === "object") return b._sbSettings
  if (typeof global !== "undefined" && global._sbSettings && typeof global._sbSettings === "object") {
    return global._sbSettings
  }
  return cachedSettings
}

function flushSettingsQueue() {
  if (settingsSaving || !pendingPatch) return
  settingsSaving = 1
  const patch = pendingPatch, cbs = pendingCbs
  pendingPatch = null; pendingCbs = []
  getJson("settings", DEFAULT_SETTINGS, (base) => {
    const next = normSettings(base, patch)
    syncSharedSettings(next)
    setJson("settings", next, (ok) => {
      settingsSaving = 0
      cbs.forEach((fn) => { try { fn(ok, next) } catch (e) {} })
      if (pendingPatch) flushSettingsQueue()
    })
  })
}

export function saveSettings(patch, cb) {
  const p = patch && typeof patch === "object" ? patch : {}
  const base = getSettingsSync()
  syncSharedSettings(normSettings(base, p))
  pendingPatch = Object.assign({}, pendingPatch || {}, p)
  if (typeof cb === "function") pendingCbs.push(cb)
  flushSettingsQueue()
  return getSettingsSync()
}
