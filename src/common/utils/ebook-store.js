import file from "@system.file"
import {getJson, setJson, getRaw, removeKey} from "./storage"
import {
  EBOOK_INDEX_KEY,
  sanitizeText,
  chapterUriFor,
  tocUriFor,
  chapterStorageKey,
  tocStorageKey,
  readBookToc
} from "./ebook-core"

export {EBOOK_INDEX_KEY, sanitizeText, readBookToc}

export function deleteBookFiles(m, cb) {
  const done = (v) => typeof cb === "function" && cb(v)
  if (!m) return done(true)
  const uris = []
  const safeId = m.id ? String(m.id).replace(/[^a-zA-Z0-9_-]/g, "") : ""
  const pfx = safeId ? `internal://files/eb_${safeId}_` : ""
  if (m.uri) uris.push(m.uri)
  if (m.tocUri) uris.push(m.tocUri)
  const kvKeys = []
  if (m.id) {
    uris.push(tocUriFor(m.id))
    kvKeys.push("ebook_body_" + m.id, tocStorageKey(m.id))
  }
  if (Array.isArray(m.chapters)) {
    for (let i = 0; i < m.chapters.length; i++) {
      if (m.chapters[i] && m.chapters[i].uri) uris.push(m.chapters[i].uri)
      if (m.id && m.chapters[i] && m.chapters[i].storageFallback) kvKeys.push(chapterStorageKey(m.id, i))
    }
  }
  if (m.id && Array.isArray(m.syncedRanges)) {
    for (let r = 0; r < m.syncedRanges.length; r++) {
      const seg = m.syncedRanges[r]
      if (!Array.isArray(seg) || seg.length < 2) continue
      const lo = Math.max(0, Number(seg[0]) || 0)
      const hi = Math.max(0, Number(seg[1]) || 0)
      for (let i = lo; i <= hi; i++) {
        uris.push(chapterUriFor(m.id, i))
        if (m.tocStorageFallback) kvKeys.push(chapterStorageKey(m.id, i))
      }
    }
  }
  const batchRun = (list, fn, onEnd) => {
    if (!list.length) return onEnd()
    let pos = 0
    const next = () => {
      if (pos >= list.length) return onEnd()
      const end = Math.min(list.length, pos + 8)
      let left = end - pos
      const tick = () => { if (--left <= 0) next() }
      for (let i = pos; i < end; i++) fn(list[i], tick)
      pos = end
    }
    next()
  }
  const runDel = (extra) => {
    const uniq = []
    const all = uris.concat(extra || [])
    for (let i = 0; i < all.length; i++) if (all[i] && uniq.indexOf(all[i]) < 0) uniq.push(all[i])
    batchRun(kvKeys, removeKey, () => {
      batchRun(uniq, (u, fin) => {
        try { file.delete({uri: u, success: fin, fail: fin}) } catch (e) { fin() }
      }, () => done(true))
    })
  }
  if (pfx) {
    try {
      file.list({
        uri: "internal://files",
        success(d) {
          const list = d && Array.isArray(d.fileList) ? d.fileList : []
          runDel(list.map((x) => x && x.uri).filter((u) => u && String(u).indexOf(pfx) === 0))
        },
        fail() {
          runDel([])
        }
      })
      return
    } catch (e) {}
  }
  runDel([])
}

export function formatWordCount(len) {
  const n = Number(len) || 0
  if (n >= 10000) return `${(n / 10000).toFixed(1)}万字`
  return `${n}字`
}

export function isChapterSynced(bookMeta, idx) {
  if (!bookMeta) return false
  if (Array.isArray(bookMeta.chapters) && bookMeta.chapters[idx]) {
    const c = bookMeta.chapters[idx]
    if (c.sampleText !== undefined || c.uri || c.storageFallback) return true
  }
  const ranges = bookMeta.syncedRanges
  if (!Array.isArray(ranges)) return false
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i]
    if (Array.isArray(r) && idx >= r[0] && idx <= r[1]) return true
  }
  return false
}

export function firstSyncedChapterIdx(bookMeta) {
  if (!bookMeta) return 0
  if (Array.isArray(bookMeta.syncedRanges) && bookMeta.syncedRanges.length > 0) {
    return Math.max(0, Number(bookMeta.syncedRanges[0][0]) || 0)
  }
  return 0
}

export function readChapterContent(bookMeta, chIdx, cb) {
  if (!bookMeta) {
    if (typeof cb === "function") cb("")
    return
  }
  if (Array.isArray(bookMeta.chapters) && bookMeta.chapters[chIdx]) {
    const ch = bookMeta.chapters[chIdx]
    if (ch.sampleText !== undefined) {
      if (typeof cb === "function") cb(sanitizeText(ch.sampleText))
      return
    }
  }
  const fallbackRead = () => {
    getRaw(chapterStorageKey(bookMeta.id, chIdx), "", (txt) => {
      if (typeof cb === "function") cb(sanitizeText(txt))
    })
  }
  const legacyCh = Array.isArray(bookMeta.chapters) ? bookMeta.chapters[chIdx] : null
  const uri = (legacyCh && legacyCh.uri) || chapterUriFor(bookMeta.id, chIdx)
  if ((legacyCh && legacyCh.storageFallback) || !uri) {
    fallbackRead()
    return
  }
  try {
    file.readText({
      uri,
      encoding: "UTF-8",
      success(data) {
        const text = data && typeof data.text === "string" ? sanitizeText(data.text) : ""
        if (text) {
          if (typeof cb === "function") cb(text)
        } else {
          fallbackRead()
        }
      },
      fail: fallbackRead
    })
  } catch (e) {
    fallbackRead()
  }
}

export function loadEbookIndex(cb, fallbackSample) {
  getJson(EBOOK_INDEX_KEY, null, (arr) => {
    if (Array.isArray(arr)) {
      if (typeof cb === "function") cb(arr)
    } else {
      if (typeof cb === "function") cb(fallbackSample ? [Object.assign({}, fallbackSample)] : [])
    }
  })
}

const POS_FILE_URI = "internal://files/sb_eb_pos.json"
const posBox = (vm) => (vm && vm.$app && vm.$app.$def) || (typeof global !== "undefined" && (global.__sbAppDef || global)) || null
const pickNewer = (a, b) => {
  if (!a || typeof a !== "object") return b && typeof b === "object" ? b : null
  if (!b || typeof b !== "object") return a
  const ta = Number(a.ts) || 0, tb = Number(b.ts) || 0
  if (ta !== tb) return tb > ta ? b : a
  const ca = Number(a.chapterIdx) || 0, cb = Number(b.chapterIdx) || 0
  if (ca !== cb) return cb > ca ? b : a
  return (Number(b.scrollY) || 0) >= (Number(a.scrollY) || 0) ? b : a
}
const mergePosMaps = (maps) => {
  const out = {}
  for (let i = 0; i < maps.length; i++) {
    const m = maps[i]
    if (!m || typeof m !== "object") continue
    const ks = Object.keys(m)
    for (let j = 0; j < ks.length; j++) {
      const k = ks[j], rec = m[k]
      if (rec && typeof rec === "object") out[k] = pickNewer(out[k], rec)
    }
  }
  return out
}
const syncSessionWithPos = (sess, pos) => {
  if (!sess || !sess.bookId || !pos || !pos[sess.bookId]) return sess || null
  const r = pos[sess.bookId], st = Number(sess.ts) || 0, rt = Number(r.ts) || 0
  if (rt > st || (rt === st && (Number(r.chapterIdx) || 0) > (Number(sess.chapterIdx) || 0))) {
    return Object.assign({}, sess, {chapterIdx: Number(r.chapterIdx) || 0, scrollY: Number(r.scrollY) || 0, fontSize: Number(r.fontSize) || Number(sess.fontSize) || 26, ts: rt})
  }
  return sess
}

let _posWriteBusy = 0, _posWriteNext = null
function flushPosFile() {
  if (_posWriteBusy || !_posWriteNext) return
  _posWriteBusy = 1
  const text = _posWriteNext
  _posWriteNext = null
  const end = () => { _posWriteBusy = 0; if (_posWriteNext) flushPosFile() }
  try {
    file.writeText({
      uri: POS_FILE_URI,
      text,
      encoding: "UTF-8",
      append: false,
      success: end,
      fail() {
        try {
          file.mkdir({
            uri: "internal://files",
            recursive: true,
            complete() {
              try {
                file.writeText({uri: POS_FILE_URI, text, encoding: "UTF-8", append: false, success: end, fail: end})
              } catch (e) {
                end()
              }
            }
          })
        } catch (e) {
          end()
        }
      }
    })
  } catch (e) { end() }
}

export function loadEbookPosState(vm, cb) {
  const bx = posBox(vm), mem = (bx && bx._sbEbState) || (typeof global !== "undefined" && global._sbEbState) || null
  let left = 3, fData = null, kvPos = null, kvSess = null
  const fin = () => {
    if (--left > 0) return
    const curMem = (bx && bx._sbEbState) || (typeof global !== "undefined" && global._sbEbState) || mem
    const pos = mergePosMaps([kvPos, fData && fData.pos, curMem && curMem.pos])
    let sess = pickNewer(pickNewer(kvSess, fData && fData.sess), curMem && curMem.sess)
    sess = syncSessionWithPos(sess, pos)
    const state = {pos, sess}
    if (bx) bx._sbEbState = state
    if (typeof global !== "undefined") global._sbEbState = state
    if (typeof cb === "function") cb(state)
  }
  getJson("ebook_read_pos", null, (m) => { kvPos = m && typeof m === "object" ? m : null; fin() })
  getJson("ebook_last_session", null, (s) => { kvSess = s && typeof s === "object" ? s : null; fin() })
  try {
    file.readText({
      uri: POS_FILE_URI, encoding: "UTF-8",
      success(d) {
        try { fData = d && d.text ? JSON.parse(d.text) : null } catch (e) { fData = null }
        fin()
      },
      fail: fin
    })
  } catch (e) { fin() }
}

export function saveEbookPosState(vm, posMap, sessObj) {
  const bx = posBox(vm), prev = (bx && bx._sbEbState) || (typeof global !== "undefined" && global._sbEbState) || {}
  const pos = mergePosMaps([prev.pos, posMap])
  const sess = sessObj !== undefined ? sessObj : prev.sess || null
  const state = {pos, sess}
  if (bx) bx._sbEbState = state
  if (typeof global !== "undefined") global._sbEbState = state
  try { _posWriteNext = JSON.stringify(state); flushPosFile() } catch (e) {}
  setJson("ebook_read_pos", pos)
  if (sessObj !== undefined) setJson("ebook_last_session", sessObj)
}

export function clearEbookPosForId(vm, id) {
  if (!id) return
  const bx = posBox(vm), cur = (bx && bx._sbEbState) || (typeof global !== "undefined" && global._sbEbState) || {}
  const pos = Object.assign({}, cur.pos || {})
  delete pos[id]
  const sess = cur.sess && cur.sess.bookId === id ? null : cur.sess || null
  const state = {pos, sess}
  if (bx) bx._sbEbState = state
  if (typeof global !== "undefined") global._sbEbState = state
  saveEbookPosState(vm, pos, sess)
}

let _progBusy = 0, _progPending = {}, _progCbs = []
function flushProgQueue() {
  if (_progBusy) return
  const ids = Object.keys(_progPending)
  if (!ids.length) return
  _progBusy = 1
  const batch = _progPending, cbs = _progCbs
  _progPending = {}; _progCbs = []
  const finish = (ok) => {
    _progBusy = 0
    for (let i = 0; i < cbs.length; i++) try { cbs[i](ok) } catch (e) {}
    if (Object.keys(_progPending).length) flushProgQueue()
  }
  getJson(EBOOK_INDEX_KEY, null, (arr) => {
    if (!Array.isArray(arr)) return finish(false)
    let changed = false
    const next = arr.map((item) => {
      if (!item || !batch[item.id]) return item
      changed = true
      const p = batch[item.id]
      return Object.assign({}, item, {chapterIdx: p.c, progress: p.p})
    })
    if (!changed) return finish(false)
    setJson(EBOOK_INDEX_KEY, next, (ok) => finish(!!ok))
  })
}

export function updateEbookProgress(id, chapterIdx, progress, cb) {
  if (!id) return typeof cb === "function" && cb(false)
  _progPending[id] = {c: Math.max(0, Number(chapterIdx) || 0), p: Math.max(0, Math.min(100, Number(progress) || 0))}
  if (typeof cb === "function") _progCbs.push(cb)
  flushProgQueue()
}

export function deleteEbookById(id, cb) {
  getJson(EBOOK_INDEX_KEY, null, (arr) => {
    const list = Array.isArray(arr) ? arr : []
    let target = null
    const next = []
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) target = list[i]
      else if (list[i]) next.push(list[i])
    }
    const finishSave = () => {
      getJson("ebook_bookmarks", {}, (bm) => {
        if (bm && typeof bm === "object" && bm[id]) {
          delete bm[id]
          setJson("ebook_bookmarks", bm)
        }
      })
      setJson(EBOOK_INDEX_KEY, next, (ok) => {
        if (typeof cb === "function") cb(!!ok, next)
      })
    }
    if (target) {
      deleteBookFiles(target, finishSave)
    } else {
      finishSave()
    }
  })
}
