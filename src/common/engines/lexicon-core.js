import {
  DICT_TOTAL,
  BANK_A_COUNT,
  BANK_TOTAL,
  FORMS_TOTAL,
  WB_CHUNK_COUNT,
  DICT_BOUNDS
} from "./lexicon-index.js"

export {DICT_TOTAL, BANK_A_COUNT, BANK_TOTAL, FORMS_TOTAL, WB_CHUNK_COUNT, DICT_BOUNDS}

const FORM_LABELS = {b: "原形", n: "名词", v: "动词", a: "形容词", d: "副词"}
export const DEFAULT_VOCAB_CFG = {dailyGoal: 10, maxSearch: 20, streak: 0, lastDay: 0}

let _lastLexGcAt = 0
let _lexGcTimer = null

function runGCSoon() {
  if (typeof global === "undefined" || typeof global.runGC !== "function") return
  const now = Date.now()
  if (now - _lastLexGcAt < 10000 || _lexGcTimer) return
  try {
    _lexGcTimer = setTimeout(() => {
      _lexGcTimer = null
      _lastLexGcAt = Date.now()
      try {
        global.runGC()
      } catch (e) {}
    }, 450)
  } catch (e) {
    _lexGcTimer = null
  }
}

function hasOwn(obj, key) {
  return !!(obj && Object.prototype.hasOwnProperty.call(obj, key))
}

export function todayDayNum(nowMs) {
  const d = new Date(Number(nowMs) || Date.now())
  return Math.floor(Date.UTC(d.getFullYear(), d.getMonth(), d.getDate()) / 86400000)
}

function pad2(n) {
  return n < 10 ? "0" + n : "" + n
}

// Zero-allocation line scanner: avoids allocating split('\n') arrays on heap
export function scanLines(text, fn) {
  if (!text) return
  let pos = 0
  const len = text.length
  while (pos < len) {
    let end = text.indexOf("\n", pos)
    if (end < 0) end = len
    const lineEnd = end > pos && text.charCodeAt(end - 1) === 13 ? end - 1 : end
    const sep = text.indexOf("|", pos)
    if (sep > pos && sep < lineEnd) {
      if (fn(text.slice(pos, sep), text.slice(sep + 1, lineEnd)) === true) return
    }
    pos = end + 1
  }
}

// Binary search over DICT_BOUNDS (~6 steps) -> exact <= 38KB chunk index
export function findDictChunk(wordLower) {
  const w = String(wordLower || "").toLowerCase()
  let lo = 0
  let hi = DICT_BOUNDS.length - 1
  while (lo < hi) {
    const mid = (lo + hi + 1) >> 1
    if (DICT_BOUNDS[mid] <= w) lo = mid
    else hi = mid - 1
  }
  return lo
}

export function findDictChunkRange(prefixLower) {
  const p = String(prefixLower || "").toLowerCase()
  if (!p) return [0, 0]
  const start = findDictChunk(p)
  const hiKey = p + "\uffff"
  let end = start
  while (end + 1 < DICT_BOUNDS.length && DICT_BOUNDS[end + 1] <= hiKey) end++
  return [start, end]
}

// Exact definition lookup: reads AT MOST 1 chunk (<= 38KB), zero cache
export function lookupWordWithReader(readAsset, word, manualMap, cb) {
  const clean = String(word || "").trim()
  const wl = clean.toLowerCase()
  if (!wl) return cb && cb(null)
  if (hasOwn(manualMap, wl) && typeof manualMap[wl] === "string" && manualMap[wl]) {
    return cb && cb({w: clean, d: manualMap[wl], manual: true})
  }
  if (!/^[a-z]/.test(wl)) return cb && cb(null)
  const cid = findDictChunk(wl)
  readAsset("d" + pad2(cid) + ".txt", (txt) => {
    let hit = null
    scanLines(txt, (w, d) => {
      if (w.toLowerCase() === wl) {
        hit = {w, d, manual: false}
        return true
      }
      return false
    })
    cb && cb(hit)
  })
}

// Hydrate definitions for a small batch reading minimal chunks 1-by-1
export function hydrateWordsWithReader(readAsset, wordList, manualMap, cb, isCancelled) {
  const cancelled = typeof isCancelled === "function" ? isCancelled : () => false
  const out = Object.create(null)
  const groups = Object.create(null)
  const needed = []
  for (let i = 0; i < wordList.length; i++) {
    const wl = String(wordList[i] || "").trim().toLowerCase()
    if (!wl || out[wl]) continue
    if (hasOwn(manualMap, wl) && typeof manualMap[wl] === "string" && manualMap[wl]) {
      out[wl] = {w: wl, d: manualMap[wl]}
      continue
    }
    if (!/^[a-z]/.test(wl)) continue
    const cid = findDictChunk(wl)
    if (!groups[cid]) {
      groups[cid] = Object.create(null)
      needed.push(cid)
    }
    groups[cid][wl] = 1
  }
  let idx = 0
  function step() {
    if (cancelled()) return
    if (idx >= needed.length) {
      runGCSoon()
      return cb && cb(out)
    }
    const cid = needed[idx++]
    const want = groups[cid]
    let rem = Object.keys(want).length
    readAsset("d" + pad2(cid) + ".txt", (txt) => {
      if (cancelled()) return
      scanLines(txt, (w, d) => {
        const wl = w.toLowerCase()
        if (want[wl]) {
          out[wl] = {w, d}
          delete want[wl]
          if (--rem <= 0) return true
        }
        return false
      })
      setTimeout(step, 0)
    })
  }
  step()
}

// Streaming EN/CN search: 0 cached chunks, cooperative 60Hz yield, cancellable
export function searchLexiconWithReader(readAsset, query, opts, cb) {
  const q = String(query || "").trim()
  const o = opts || {}
  const maxRes = Math.max(5, Math.min(50, Number(o.maxResults) || 20))
  const manual = o.manualMap && typeof o.manualMap === "object" ? o.manualMap : null
  const onProg = typeof o.onProgress === "function" ? o.onProgress : null
  const cancelled = typeof o.isCancelled === "function" ? o.isCancelled : () => false
  if (!q) return cb && cb([])

  const isCn = /[\u4e00-\u9fff]/.test(q)
  const ql = q.toLowerCase()
  const results = []
  const seen = Object.create(null)
  let subHits = 0

  function pushHit(w, d, score, isManual) {
    const wl = w.toLowerCase()
    if (seen[wl]) return
    seen[wl] = 1
    results.push({w, d, sc: score, m: !!isManual})
  }

  if (manual) {
    const mKeys = Object.keys(manual)
    for (let i = 0; i < mKeys.length && results.length < maxRes; i++) {
      const w = mKeys[i]
      const d = String(manual[w] || "")
      if (!d) continue
      const wl = w.toLowerCase()
      if (isCn) {
        if (d.indexOf(q) >= 0) pushHit(w, d, 110, true)
      } else {
        if (wl === ql) pushHit(w, d, 110, true)
        else if (wl.indexOf(ql) === 0) pushHit(w, d, 95, true)
        else if (wl.indexOf(ql) > 0) pushHit(w, d, 75, true)
      }
    }
  }

  if (!isCn) {
    const firstCh = ql.charAt(0)
    if (!/[a-z]/.test(firstCh)) {
      if (onProg) onProg(100)
      return cb && cb(results.slice(0, maxRes))
    }
    const [sCid, eCid] = findDictChunkRange(ql)
    const cids = []
    for (let c = sCid; c <= eCid; c++) cids.push(c)
    const letterRange = findDictChunkRange(firstCh)
    const extraCids = []
    if (ql.length >= 3) {
      for (let c = letterRange[0]; c <= letterRange[1]; c++) {
        if (c < sCid || c > eCid) extraCids.push(c)
      }
    }
    let idx = 0
    let inExtra = false

    function nextEn() {
      if (cancelled()) return
      const arr = inExtra ? extraCids : cids
      if (idx >= arr.length) {
        if (!inExtra && results.length < Math.min(8, maxRes) && extraCids.length > 0) {
          inExtra = true
          idx = 0
          return setTimeout(nextEn, 0)
        }
        results.sort((a, b) => b.sc - a.sc || a.w.length - b.w.length || (a.w < b.w ? -1 : 1))
        if (onProg) onProg(100)
        runGCSoon()
        return cb && cb(results.slice(0, maxRes))
      }
      const cid = arr[idx++]
      const pct = Math.min(95, Math.round(((idx + (inExtra ? cids.length : 0)) / Math.max(1, cids.length + extraCids.length)) * 100))
      readAsset("d" + pad2(cid) + ".txt", (txt) => {
        if (cancelled()) return
        const hiPrefix = ql + "\uffff"
        scanLines(txt, (w, d) => {
          const wl = w.toLowerCase()
          if (seen[wl]) return false
          let sc = 0
          if (wl === ql) sc = 100
          else if (wl.indexOf(ql) === 0) sc = 90
          else if (wl.indexOf(ql) > 0) sc = 70
          if (sc >= 90) {
            pushHit(w, d, sc, false)
          } else if (sc === 70) {
            if (subHits < maxRes) {
              subHits++
              pushHit(w, d, sc, false)
            }
            if (inExtra && results.length >= maxRes * 2) return true
          }
          if (!inExtra && wl > hiPrefix && results.length >= maxRes) return true
          return false
        })
        if (onProg) onProg(pct)
        setTimeout(nextEn, 0)
      })
    }
    return nextEn()
  }

  let cid = 0
  const total = DICT_BOUNDS.length
  function nextCn() {
    if (cancelled()) return
    if (cid >= total || results.length >= maxRes) {
      results.sort((a, b) => b.sc - a.sc)
      if (onProg) onProg(100)
      runGCSoon()
      return cb && cb(results.slice(0, maxRes))
    }
    const cur = cid++
    readAsset("d" + pad2(cur) + ".txt", (txt) => {
      if (cancelled()) return
      scanLines(txt, (w, d) => {
        if (d.indexOf(q) >= 0) {
          const exact = d === q || d.indexOf(q + "；") >= 0 || d.indexOf(q + "，") >= 0
          pushHit(w, d, exact ? 100 : 80, false)
          if (results.length >= maxRes) return true
        }
        return false
      })
      if (onProg) onProg(Math.round(((cur + 1) / total) * 100))
      setTimeout(nextCn, 0)
    })
  }
  nextCn()
}

// On-demand bidirectional word forms lookup: scans 25KB forms.txt flat (0 RAM cache)
export function lookupWordFormsWithReader(readAsset, word, cb) {
  const wl = String(word || "").trim().toLowerCase()
  if (!wl) return cb && cb([])
  readAsset("forms.txt", (txt) => {
    let exactOut = null
    let fallbackOut = null
    function buildForms(base, pairs) {
      const list = []
      const seenW = Object.create(null)
      seenW[wl] = 1
      if (base !== wl && !seenW[base]) {
        seenW[base] = 1
        list.push({type: FORM_LABELS.b, word: base})
      }
      for (let i = 0; i < pairs.length; i++) {
        const c = pairs[i].indexOf(":")
        if (c <= 0) continue
        const k = pairs[i].slice(0, c)
        const fw = pairs[i].slice(c + 1)
        const fwl = fw.toLowerCase()
        if (fw && !seenW[fwl]) {
          seenW[fwl] = 1
          list.push({type: FORM_LABELS[k] || k, word: fw})
        }
      }
      return list
    }
    scanLines(txt, (base, rest) => {
      const pairs = rest.split(",")
      if (base === wl) {
        exactOut = buildForms(base, pairs)
        return true
      }
      if (!fallbackOut) {
        for (let i = 0; i < pairs.length; i++) {
          const c = pairs[i].indexOf(":")
          if (c > 0 && pairs[i].slice(c + 1) === wl) {
            fallbackOut = buildForms(base, pairs)
            break
          }
        }
      }
      return false
    })
    cb && cb(exactOut || fallbackOut || [])
  })
}

export function getTodayWordWithReader(readAsset, cb, nowMs) {
  const day = todayDayNum(nowMs)
  const cid = day % DICT_BOUNDS.length
  readAsset("d" + pad2(cid) + ".txt", (txt) => {
    if (!txt) return cb && cb({w: "spark", d: "火花；灵感；激发"})
    let count = 0
    scanLines(txt, () => {
      count++
      return false
    })
    if (!count) return cb && cb({w: "spark", d: "火花；灵感；激发"})
    const target = (day * 37 + 13) % count
    let i = 0
    let hit = {w: "spark", d: "火花；灵感；激发"}
    scanLines(txt, (w, d) => {
      if (i++ === target) {
        hit = {w, d}
        return true
      }
      return false
    })
    cb && cb(hit)
  })
}

export function getRandomWordWithReader(readAsset, cb) {
  const cid = Math.floor(Math.random() * DICT_BOUNDS.length)
  readAsset("d" + pad2(cid) + ".txt", (txt) => {
    if (!txt) return cb && cb({w: "spark", d: "火花；灵感；激发"})
    let count = 0
    scanLines(txt, () => {
      count++
      return false
    })
    if (!count) return cb && cb({w: "spark", d: "火花；灵感；激发"})
    const target = Math.floor(Math.random() * count)
    let i = 0
    let hit = {w: "spark", d: "火花；灵感；激发"}
    scanLines(txt, (w, d) => {
      if (i++ === target) {
        hit = {w, d}
        return true
      }
      return false
    })
    runGCSoon()
    cb && cb(hit)
  })
}

function shuffleSlice(arr, limit) {
  const a = arr.slice()
  const n = Math.min(limit, a.length)
  for (let i = 0; i < n; i++) {
    const j = i + Math.floor(Math.random() * (a.length - i))
    const t = a[i]
    a[i] = a[j]
    a[j] = t
  }
  return a.slice(0, n)
}

export function pickStudySessionWithReader(readAsset, mode, count, progMap, manualMap, cb) {
  const prog = progMap && typeof progMap === "object" ? progMap : {}
  const lim = Math.max(3, Math.min(30, Number(count) || 10))

  if (mode === "review" || mode === "wrong") {
    const keys = Object.keys(prog)
    const cands = []
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      const rec = prog[k]
      const lv = Array.isArray(rec) ? Number(rec[0]) || 0 : 0
      const dy = Array.isArray(rec) ? Number(rec[1]) || 0 : 0
      if (mode === "wrong" ? lv === 0 : lv < 3) cands.push({w: k, lv, dy})
    }
    cands.sort((a, b) => a.lv - b.lv || a.dy - b.dy)
    const picked = cands.slice(0, lim)
    if (!picked.length) return cb && cb({words: [], label: mode === "wrong" ? "错题专练" : "智能复习"})
    return hydrateWordsWithReader(
      readAsset,
      picked.map((x) => x.w),
      manualMap,
      (map) => {
        const words = []
        for (let i = 0; i < picked.length; i++) {
          const it = map[picked[i].w]
          if (it && it.d) words.push({w: it.w, d: it.d, lv: picked[i].lv})
        }
        cb && cb({words, label: mode === "wrong" ? "错题专练" : "智能复习"})
      }
    )
  }

  let wbIdx = 0
  function tryBank() {
    if (wbIdx >= WB_CHUNK_COUNT) {
      return cb && cb({words: [], label: "全部学完"})
    }
    const curIdx = wbIdx++
    readAsset("wb" + curIdx + ".txt", (txt) => {
      const avail = []
      scanLines(txt, (w, d) => {
        if (!hasOwn(prog, w.toLowerCase())) avail.push({w, d, lv: 0})
        return false
      })
      if (avail.length > 0) {
        const picked = shuffleSlice(avail, lim)
        const label = curIdx < 3 ? "核心词库 A" : "进阶词库 B"
        runGCSoon()
        return cb && cb({words: picked, label})
      }
      setTimeout(tryBank, 0)
    })
  }
  tryBank()
}

export function pickQuizSessionWithReader(readAsset, count, progMap, manualMap, cb) {
  const prog = progMap && typeof progMap === "object" ? progMap : {}
  const lim = Math.max(4, Math.min(12, Number(count) || 8))
  const learnedKeys = Object.keys(prog)
  const pickedLearned = shuffleSlice(learnedKeys, lim)

  function finishWithPool(pool) {
    const clean = []
    const seen = Object.create(null)
    for (let i = 0; i < pool.length; i++) {
      const it = pool[i]
      if (!it || !it.w || !it.d) continue
      const wl = it.w.toLowerCase()
      if (!seen[wl]) {
        seen[wl] = 1
        clean.push({w: it.w, d: it.d})
      }
    }
    const qs = clean.slice(0, Math.min(lim, clean.length))
    runGCSoon()
    cb && cb({questions: qs, pool: clean})
  }

  hydrateWordsWithReader(readAsset, pickedLearned, manualMap, (hMap) => {
    const base = []
    for (let i = 0; i < pickedLearned.length; i++) {
      const it = hMap[pickedLearned[i]]
      if (it && it.d) base.push(it)
    }
    if (base.length >= Math.max(lim, 6)) return finishWithPool(base)
    readAsset("wb0.txt", (txt) => {
      const extra = []
      scanLines(txt, (w, d) => {
        if (!hMap[w.toLowerCase()]) extra.push({w, d})
        return false
      })
      const need = Math.max(12, lim + 4) - base.length
      finishWithPool(base.concat(shuffleSlice(extra, need)))
    })
  })
}

export function buildQuizOptions(item, pool, quizMode) {
  const isEn2Cn = quizMode !== "cn2en"
  const correct = isEn2Cn ? item.d : item.w
  const distractors = []
  for (let i = 0; i < pool.length; i++) {
    const p = pool[i]
    if (!p || p.w.toLowerCase() === item.w.toLowerCase()) continue
    const val = isEn2Cn ? p.d : p.w
    if (val && val !== correct && distractors.indexOf(val) < 0) distractors.push(val)
  }
  const opts = [correct].concat(shuffleSlice(distractors, 2))
  const shuffled = shuffleSlice(opts, opts.length)
  return {
    question: isEn2Cn ? item.w : item.d,
    options: shuffled,
    correctIndex: shuffled.indexOf(correct)
  }
}

export function applyWordResult(prog, word, known, nowMs) {
  const wl = String(word || "").trim().toLowerCase()
  if (!wl) return prog
  const day = todayDayNum(nowMs)
  const cur = Array.isArray(prog[wl]) ? prog[wl] : null
  const nextLv = known ? Math.min(5, (cur ? Number(cur[0]) || 0 : 0) + 1) : 0
  prog[wl] = [nextLv, day]
  return prog
}

export function calcVocabStats(prog, cfg, nowMs) {
  const p = prog && typeof prog === "object" ? prog : {}
  const c = cfg || DEFAULT_VOCAB_CFG
  const today = todayDayNum(nowMs)
  const dObj = new Date(Number(nowMs) || Date.now())
  const dow = dObj.getDay()
  const weekStart = today - (dow === 0 ? 6 : dow - 1)
  const keys = Object.keys(p)
  let mastered = 0
  let wrong = 0
  let todayDone = 0
  let weekDone = 0
  for (let i = 0; i < keys.length; i++) {
    const rec = p[keys[i]]
    if (!Array.isArray(rec)) continue
    const lv = Number(rec[0]) || 0
    const dy = Number(rec[1]) || 0
    if (lv >= 3) mastered++
    if (lv === 0) wrong++
    if (dy === today) todayDone++
    if (dy >= weekStart) weekDone++
  }
  const learned = keys.length
  const dailyGoal = Math.max(5, Number(c.dailyGoal) || 10)
  const weeklyGoal = dailyGoal * 7
  const streak =
    c.lastDay === today || c.lastDay === today - 1 ? Math.max(0, Number(c.streak) || 0) : 0
  return {
    learned,
    unlearned: Math.max(0, BANK_TOTAL - learned),
    mastered,
    wrong,
    todayDone,
    dailyGoal,
    totalPct: Math.min(100, Math.round((learned / BANK_TOTAL) * 100)),
    weekPct: Math.min(100, Math.round((weekDone / weeklyGoal) * 100)),
    streak
  }
}
