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
  let pending = 2
  let anyOk = false
  const done = (ok) => {
    if (ok) anyOk = true
    pending--
    if (pending <= 0 && typeof cb === "function") cb(anyOk)
  }
  // Write both the bare key and the sb_v1_ prefixed key: some old
  // Vela 3.6/4 runtimes drop one of them, either one proves consent.
  const keys = [ACK_KV_KEY, "sb_v1_" + ACK_KV_KEY]
  for (let i = 0; i < keys.length; i++) {
    try {
      storage.set({
        key: keys[i],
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
}

function readAckKvKey(key, cb) {
  try {
    storage.get({
      key: key,
      default: "",
      success(data) {
        cb(parseAckVer(data), true)
      },
      fail() {
        cb(0, false)
      }
    })
  } catch (e) {
    cb(0, false)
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

  let pending = 4
  let finished = false
  let kvVer = 0
  let fileVer = 0
  let cfgVer = 0
  let responded = 0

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
    // No layer answered at all: report unknown (-1) instead of
    // "never agreed", so callers retry instead of re-showing policy.
    if (responded === 0 && !finished) {
      finished = true
      readInFlight = false
      const q = readWaiters
      readWaiters = []
      for (let i = 0; i < q.length; i++) {
        try {
          q[i](-1)
        } catch (e) {}
      }
      return
    }
    flush(Math.max(kvVer, fileVer, cfgVer), false)
  }, 4000)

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

  readAckKvKey(ACK_KV_KEY, (v, ok) => {
    if (ok) responded++
    if (v > kvVer) kvVer = v
    stepDone()
  })
  readAckKvKey("sb_v1_" + ACK_KV_KEY, (v, ok) => {
    if (ok) responded++
    if (v > kvVer) kvVer = v
    stepDone()
  })

  try {
    file.readText({
      uri: ACK_FILE_URI,
      success(data) {
        responded++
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
    responded++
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
  // Read back after writes settle; retry the kv layer once if the
  // value did not stick (seen on Vela 3.6/4 devices re-showing policy).
  setTimeout(() => {
    if (target <= 0) return
    readAckKvKey(ACK_KV_KEY, (v1) => {
      if (v1 >= target) return
      readAckKvKey("sb_v1_" + ACK_KV_KEY, (v2) => {
        if (v2 < target) writeAckKv(target, null)
      })
    })
  }, 600)
}

export function resetPolicyAck(cb, vm) {
  memAckVer = -1
  readInFlight = false
  readWaiters = []
  const appDef = getAppDef(vm)
  if (appDef) appDef._sbPolicyAckVer = -1

  let pending = 3
  let finished = false
  const doneOne = () => {
    pending--
    if (pending <= 0 && !finished) {
      finished = true
      clearTimeout(guard)
      if (typeof cb === "function") cb(true)
    }
  }
  const guard = setTimeout(() => {
    if (!finished) {
      finished = true
      if (typeof cb === "function") cb(true)
    }
  }, 1500)

  const keys = [ACK_KV_KEY, "sb_v1_" + ACK_KV_KEY]
  for (let i = 0; i < keys.length; i++) {
    try {
      storage.delete({key: keys[i], success: doneOne, fail: doneOne})
    } catch (e) {
      doneOne()
    }
  }
  try {
    file.delete({uri: ACK_FILE_URI, success: doneOne, fail: doneOne})
  } catch (e) {
    doneOne()
  }
}
