import file from "@system.file"
import {getJson, setJson} from "../utils/storage"
import {
  DICT_TOTAL,
  BANK_A_COUNT,
  BANK_TOTAL,
  FORMS_TOTAL,
  WB_CHUNK_COUNT,
  DEFAULT_VOCAB_CFG,
  todayDayNum,
  findDictChunk,
  findDictChunkRange,
  lookupWordWithReader,
  hydrateWordsWithReader,
  searchLexiconWithReader,
  lookupWordFormsWithReader,
  getTodayWordWithReader,
  getRandomWordWithReader,
  pickStudySessionWithReader,
  pickQuizSessionWithReader,
  buildQuizOptions,
  applyWordResult,
  calcVocabStats
} from "./lexicon-core"

export {
  DICT_TOTAL,
  BANK_A_COUNT,
  BANK_TOTAL,
  FORMS_TOTAL,
  WB_CHUNK_COUNT,
  DEFAULT_VOCAB_CFG,
  todayDayNum,
  findDictChunk,
  findDictChunkRange,
  buildQuizOptions,
  applyWordResult,
  calcVocabStats
}

const DICT_DIRS = ["/common/dict/", "internal://app/common/dict/", "common/dict/"]
let _dirIdx = 0

function readVelaAsset(fname, cb) {
  let tries = 0
  function attempt(idx) {
    try {
      file.readText({
        uri: DICT_DIRS[idx] + fname,
        success(res) {
          _dirIdx = idx
          cb(res && typeof res.text === "string" ? res.text : "")
        },
        fail() {
          if (++tries < DICT_DIRS.length) attempt((idx + 1) % DICT_DIRS.length)
          else cb("")
        }
      })
    } catch (e) {
      if (++tries < DICT_DIRS.length) attempt((idx + 1) % DICT_DIRS.length)
      else cb("")
    }
  }
  attempt(_dirIdx)
}

export function lookupWord(word, manualMap, cb) {
  return lookupWordWithReader(readVelaAsset, word, manualMap, cb)
}

export function hydrateWords(wordList, manualMap, cb, isCancelled) {
  return hydrateWordsWithReader(readVelaAsset, wordList, manualMap, cb, isCancelled)
}

export function searchLexicon(query, opts, cb) {
  return searchLexiconWithReader(readVelaAsset, query, opts, cb)
}

export function lookupWordForms(word, cb) {
  return lookupWordFormsWithReader(readVelaAsset, word, cb)
}

export function getTodayWord(cb, nowMs) {
  return getTodayWordWithReader(readVelaAsset, cb, nowMs)
}

export function getRandomWord(cb) {
  return getRandomWordWithReader(readVelaAsset, cb)
}

export function pickStudySession(mode, count, progMap, manualMap, cb) {
  return pickStudySessionWithReader(readVelaAsset, mode, count, progMap, manualMap, cb)
}

export function pickQuizSession(count, progMap, manualMap, cb) {
  return pickQuizSessionWithReader(readVelaAsset, count, progMap, manualMap, cb)
}

export function loadVocabCfg(cb) {
  getJson("vocab_cfg", null, (raw) => {
    const c = raw && typeof raw === "object" ? raw : {}
    cb &&
      cb({
        dailyGoal: Math.max(5, Math.min(30, Number(c.dailyGoal) || 10)),
        maxSearch: Math.max(10, Math.min(50, Number(c.maxSearch) || 20)),
        streak: Math.max(0, Number(c.streak) || 0),
        lastDay: Number(c.lastDay) || 0
      })
  })
}

const _keyQueues = Object.create(null)
function enqueueKey(key, task) {
  let q = _keyQueues[key]
  if (!q) q = _keyQueues[key] = {running: false, list: []}
  q.list.push(task)
  if (q.running) return
  q.running = true
  function next() {
    if (!q.list.length) {
      q.running = false
      return
    }
    const fn = q.list.shift()
    let done = false
    const finish = () => {
      if (done) return
      done = true
      next()
    }
    try {
      fn(finish)
    } catch (e) {
      finish()
    }
  }
  next()
}

export function saveVocabCfg(patch, cb) {
  enqueueKey("vocab_cfg", (done) => {
    loadVocabCfg((cur) => {
      const next = Object.assign({}, cur, patch || {})
      setJson("vocab_cfg", next, (ok) => {
        done()
        cb && cb(ok, next)
      })
    })
  })
}

export function loadVocabProg(cb) {
  getJson("vocab_prog", {}, (raw) => {
    cb && cb(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {})
  })
}

export function saveVocabProg(prog, cb) {
  setJson("vocab_prog", prog || {}, cb)
}

export function touchStudyStreak(cfg, cb, nowMs) {
  const today = todayDayNum(nowMs)
  const c = cfg || DEFAULT_VOCAB_CFG
  let streak = Number(c.streak) || 0
  if (c.lastDay === today) return cb && cb(c)
  streak = c.lastDay === today - 1 ? streak + 1 : 1
  saveVocabCfg({streak, lastDay: today}, (ok, next) => cb && cb(next))
}

export function loadVocabFavs(cb) {
  getJson("vocab_favs", [], (arr) => cb && cb(Array.isArray(arr) ? arr : []))
}

export function toggleVocabFav(word, def, cb) {
  const clean = String(word || "").trim()
  const wl = clean.toLowerCase()
  if (!wl) return cb && cb(false, [])
  enqueueKey("vocab_favs", (done) => {
    loadVocabFavs((list) => {
      const idx = list.findIndex((x) => x && String(x.w || "").toLowerCase() === wl)
      let isFav = false
      if (idx >= 0) {
        list.splice(idx, 1)
      } else {
        list.unshift({w: clean, d: String(def || "").slice(0, 140), t: Date.now()})
        isFav = true
      }
      const next = list.slice(0, 100)
      setJson("vocab_favs", next, () => {
        done()
        cb && cb(isFav, next)
      })
    })
  })
}

export function loadVocabHist(cb) {
  getJson("vocab_hist", [], (arr) => cb && cb(Array.isArray(arr) ? arr : []))
}

export function pushVocabHist(word, def) {
  const clean = String(word || "").trim()
  const wl = clean.toLowerCase()
  if (!wl) return
  enqueueKey("vocab_hist", (done) => {
    loadVocabHist((list) => {
      const next = list.filter((x) => x && String(x.w || "").toLowerCase() !== wl)
      next.unshift({w: clean, d: String(def || "").slice(0, 100), t: Date.now()})
      setJson("vocab_hist", next.slice(0, 30), done)
    })
  })
}

export function loadManualDict(cb) {
  getJson("vocab_manual", {}, (raw) => {
    cb && cb(raw && typeof raw === "object" && !Array.isArray(raw) ? raw : {})
  })
}

export function saveManualWord(word, def, cb) {
  const wl = String(word || "").trim().toLowerCase().slice(0, 32)
  const d = String(def || "").trim().slice(0, 140)
  if (!wl || !d) return cb && cb(false)
  enqueueKey("vocab_manual", (done) => {
    loadManualDict((map) => {
      const keys = Object.keys(map)
      if (!Object.prototype.hasOwnProperty.call(map, wl) && keys.length >= 100) delete map[keys[0]]
      map[wl] = d
      setJson("vocab_manual", map, (ok) => {
        done()
        cb && cb(ok, map)
      })
    })
  })
}

export function removeManualWord(word, cb) {
  const wl = String(word || "").trim().toLowerCase()
  enqueueKey("vocab_manual", (done) => {
    loadManualDict((map) => {
      delete map[wl]
      setJson("vocab_manual", map, (ok) => {
        done()
        cb && cb(ok, map)
      })
    })
  })
}
