import storage from "@system.storage"
import file from "@system.file"
import {loadSettingsCached, saveSettingsCached} from "./app-cache"
import {POLICY_VERSION, ACK_KV_KEY, ACK_FILE_URI} from "./policy"

let memAckVer = -1
let readInFlight = false
let readWaiters = []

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

function writeAckFileOnce(ver, cb) {
  try {
    file.writeText({
      uri: ACK_FILE_URI,
      text: String(ver),
      success() {
        cb(true)
      },
      fail() {
        cb(false)
      }
    })
  } catch (e) {
    cb(false)
  }
}

function writeAckFile(ver, cb) {
  const done = (ok) => {
    if (typeof cb === "function") cb(ok)
  }
  writeAckFileOnce(ver, (ok) => {
    if (ok) {
      done(true)
      return
    }
    try {
      if (typeof file.mkdir === "function") {
        file.mkdir({
          uri: "internal://files/",
          recursive: true,
          success() {
            writeAckFileOnce(ver, done)
          },
          fail() {
            writeAckFileOnce(ver, done)
          }
        })
        return
      }
    } catch (e) {}
    done(false)
  })
}

export function getPolicyAckImmediate(vm) {
  const appDef = getAppDef(vm)
  const appV = appDef && typeof appDef._sbPolicyAckVer === "number" ? appDef._sbPolicyAckVer : -1
  return Math.max(appV, memAckVer)
}

export function readPolicyAck(cb, vm) {
  const appDef = getAppDef(vm)
  const imm = getPolicyAckImmediate(vm)
  if (imm >= POLICY_VERSION) {
    if (appDef) appDef._sbPolicyAckVer = imm
    if (typeof cb === "function") cb(imm)
    return
  }

  if (typeof cb === "function") readWaiters.push(cb)
  if (readInFlight) return
  readInFlight = true

  let pending = 3
  let finished = false
  let kvVer = 0
  let fileVer = 0
  let cfgVer = 0

  const flush = (best, allDone) => {
    if (finished) return
    finished = true
    readInFlight = false
    clearTimeout(guardTimer)
    const finalV = Math.max(best, memAckVer > 0 ? memAckVer : 0)
    memAckVer = finalV
    if (appDef) appDef._sbPolicyAckVer = finalV
    if (allDone && finalV > 0) {
      if (kvVer < finalV) writeAckKv(finalV)
      if (fileVer < finalV) writeAckFile(finalV)
    }
    const q = readWaiters
    readWaiters = []
    for (let i = 0; i < q.length; i++) {
      try {
        q[i](finalV)
      } catch (e) {}
    }
  }

  const guardTimer = setTimeout(() => {
    flush(Math.max(kvVer, fileVer, cfgVer), false)
  }, 2500)

  const stepDone = () => {
    const curBest = Math.max(kvVer, fileVer, cfgVer)
    pending--
    // Early-resolve as soon as ANY persistence layer proves user already agreed!
    if (curBest >= POLICY_VERSION && !finished) {
      flush(curBest, pending <= 0)
    }
    if (pending <= 0) {
      if (!finished) {
        flush(curBest, true)
      } else if (curBest > 0) {
        if (kvVer < curBest) writeAckKv(curBest)
        if (fileVer < curBest) writeAckFile(curBest)
      }
    }
  }

  try {
    storage.get({
      key: ACK_KV_KEY,
      default: "",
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
  memAckVer = target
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
  }, 2000)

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
