import {DEFAULT_SETTINGS, loadSettings, saveSettings, getJson, setJson, clearAllStorage} from "./storage"

function norm(raw) {
  const next = Object.assign({}, DEFAULT_SETTINGS, raw || {})
  if (!Array.isArray(next.pinnedTools)) next.pinnedTools = DEFAULT_SETTINGS.pinnedTools.slice()
  if (!Array.isArray(next.hiddenTools)) next.hiddenTools = []
  return next
}

function getAppDef(vmOrApp) {
  if (!vmOrApp || typeof vmOrApp !== "object") return null
  if (vmOrApp.$app && vmOrApp.$app.$def) return vmOrApp.$app.$def
  if (vmOrApp._sbCache || typeof vmOrApp.onCreate === "function") return vmOrApp
  return null
}

function ensureCache(vmOrApp) {
  const appDef = getAppDef(vmOrApp)
  if (!appDef) return null
  if (!appDef._sbCache || typeof appDef._sbCache !== "object") {
    appDef._sbCache = {
      settings: norm(null),
      recentIds: [],
      settingsReady: false,
      recentReady: false
    }
  }
  return appDef._sbCache
}

function mirrorGlobal(appDef, cfg) {
  if (!cfg || typeof cfg !== "object") return
  const hap = cfg.haptic !== false
  if (appDef) {
    appDef._sbSettings = cfg
    appDef._sbHaptic = hap
  }
  if (typeof global !== "undefined") {
    global._sbSettings = cfg
    global._sbHaptic = hap
  }
}

export function bindAppCache(appDef) {
  const cache = ensureCache(appDef)
  if (!cache) return
  if (!cache.settingsReady) {
    loadSettings((cfg) => {
      if (!cache.settingsDirty) {
        cache.settings = norm(cfg)
      } else {
        cache.settings = norm(Object.assign({}, cfg || {}, cache.settings || {}))
      }
      cache.settingsReady = true
      mirrorGlobal(appDef, cache.settings)
    })
  }
  if (!cache.recentReady) {
    getJson("recent_tools", [], (arr) => {
      if (!cache.recentReady) {
        cache.recentIds = Array.isArray(arr) ? arr.slice(0, 12) : []
        cache.recentReady = true
      }
    })
  }
}

export function getSettingsImmediate(vm) {
  const cache = ensureCache(vm)
  if (cache && cache.settings) {
    return {settings: cache.settings, ready: !!cache.settingsReady}
  }
  return {settings: norm(null), ready: false}
}

export function getRecentImmediate(vm) {
  const cache = ensureCache(vm)
  if (cache) {
    return {recentIds: Array.isArray(cache.recentIds) ? cache.recentIds : [], ready: !!cache.recentReady}
  }
  return {recentIds: [], ready: false}
}

export function loadSettingsCached(cb, vm) {
  const appDef = getAppDef(vm)
  const cache = ensureCache(vm)
  loadSettings((cfg) => {
    const merged = norm(cfg)
    if (cache) {
      cache.settings = merged
      cache.settingsReady = true
    }
    mirrorGlobal(appDef, merged)
    if (typeof cb === "function") cb(merged)
  })
}

export function saveSettingsCached(patch, cb, vm) {
  const appDef = getAppDef(vm)
  const cache = ensureCache(vm)
  if (cache) {
    cache.settings = norm(Object.assign({}, cache.settings, patch || {}))
    cache.settingsReady = true
    cache.settingsDirty = true
    mirrorGlobal(appDef, cache.settings)
  }
  return saveSettings(patch, cb)
}

export function recordRecentCached(toolId, cb, vm) {
  if (!toolId) return
  const idStr = String(toolId)
  const cache = ensureCache(vm)
  if (cache) {
    if (cache.settings && cache.settings.showRecent === false) {
      if (typeof cb === "function") cb(false)
      return
    }
    const list = (Array.isArray(cache.recentIds) ? cache.recentIds : []).filter((x) => x && x !== idStr)
    list.unshift(idStr)
    cache.recentIds = list.slice(0, 12)
    cache.recentReady = true
  }
  loadSettings((cfg) => {
    if (cfg && cfg.showRecent === false) return cb && cb(false)
    getJson("recent_tools", [], (arr) => {
      const list = Array.isArray(arr) ? arr.filter((x) => x && x !== idStr) : []
      list.unshift(idStr)
      setJson("recent_tools", list.slice(0, 12), cb)
    })
  })
}

export function clearAllStorageCached(cb, vm) {
  const appDef = getAppDef(vm)
  const cache = ensureCache(vm)
  if (cache) {
    cache.settings = norm(null)
    cache.recentIds = []
    cache.settingsReady = true
    cache.settingsDirty = false
    cache.recentReady = true
    mirrorGlobal(appDef, cache.settings)
  }
  if (appDef) appDef._sbPolicyAckVer = 0
  clearAllStorage(cb)
}
