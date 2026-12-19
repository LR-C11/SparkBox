import storage from "@system.storage"
import file from "@system.file"
import {loadSettingsCached, saveSettingsCached} from "./app-cache"
import {POLICY_VERSION, ACK_KV_KEY, ACK_FILE_URI} from "./policy"

function getAppDef(vm) {
  if (!vm || typeof vm !== "object") return null
  if (vm.$app && vm.$app.$def) return vm.$app.$def
  if (typeof vm.onCreate === "function" || "_sbCache" in vm) return vm
  return null
}

function parseAckVer(raw) {
  if (raw === undefined || raw === null || raw === "") return 0
  if (typeof raw === "object") {
    if ("data" in raw) return parseAckVer(raw.data)
    if ("value" in raw) return parseAckVer(raw.value)
    if ("text" in raw) return parseAckVer(raw.text)
    return 0
  }
  const n = parseInt(String(raw).trim(), 10)
  return isNaN(n) || n < 0 ? 0 : n
}

function writeAckKv(ver, cb) {
  const done = (ok) => {
    if (typeof cb === "function") cb(ok)
  }
  try {
    storage.set({
      key: ACK_KV_KEY,
      value: String(ver),
      success() {
        done(true)
      },
      fail() {
        done(false)
      }
    })
  } catch (e) {
    done(false)
  }
}

function writeAckFile(ver, cb) {
  const done = (ok) => {
    if (typeof cb === "function") cb(ok)
  }
  try {
    file.writeText({
      uri: ACK_FILE_URI,
      text: String(ver),
      success() {
        done(true)
      },
      fail() {
        done(false)
      }
    })
  } catch (e) {
    done(false)
  }
}

export function getPolicyAckImmediate(vm) {
  const appDef = getAppDef(vm)
  if (appDef && typeof appDef._sbPolicyAckVer === "number") {
    return appDef._sbPolicyAckVer
  }
  return -1
}

export function readPolicyAck(cb, vm) {
  const appDef = getAppDef(vm)
  if (appDef && typeof appDef._sbPolicyAckVer === "number" && appDef._sbPolicyAckVer >= POLICY_VERSION) {
    if (typeof cb === "function") cb(appDef._sbPolicyAckVer)
    return
  }

  let pending = 3
  let finished = false
  let kvVer = 0
  let fileVer = 0
  let cfgVer = 0

  const finish = () => {
    if (finished) return
    finished = true
    const best = Math.max(kvVer, fileVer, cfgVer)
    if (appDef) appDef._sbPolicyAckVer = best
    if (best > 0) {
      if (kvVer < best) writeAckKv(best)
      if (fileVer < best) writeAckFile(best)
    }
    if (typeof cb === "function") cb(best)
  }

  const guardTimer = setTimeout(() => {
    finish()
  }, 800)

  const stepDone = () => {
    pending--
    if (pending <= 0) {
      clearTimeout(guardTimer)
      finish()
    }
  }

  try {
    storage.get({
      key: ACK_KV_KEY,
      success(data) {
        kvVer = parseAckVer(data)
        stepDone()
      },
      fail() {
        stepDone()
      }
    })
  } catch (e) {
    stepDone()
  }

  try {
    file.readText({
      uri: ACK_FILE_URI,
      success(data) {
        fileVer = parseAckVer(data && typeof data === "object" ? data.text : data)
        stepDone()
      },
      fail() {
        stepDone()
      }
    })
  } catch (e) {
    stepDone()
  }

  loadSettingsCached((cfg) => {
    cfgVer = parseAckVer(cfg && cfg.onboardingVer)
    stepDone()
  }, vm)
}

export function savePolicyAck(ver, cb, vm) {
  const target = Math.max(0, Number(ver) || 0)
  const appDef = getAppDef(vm)
  if (appDef) appDef._sbPolicyAckVer = target

  let pending = 3
  let finished = false
  let anyOk = false

  const finish = () => {
    if (finished) return
    finished = true
    if (typeof cb === "function") cb(anyOk)
  }

  const guardTimer = setTimeout(() => {
    finish()
  }, 800)

  const doneOne = (ok) => {
    if (ok) anyOk = true
    pending--
    if (pending <= 0) {
      clearTimeout(guardTimer)
      finish()
    }
  }

  writeAckKv(target, doneOne)
  writeAckFile(target, doneOne)
  saveSettingsCached({onboardingVer: target}, (ok) => doneOne(ok), vm)
}
