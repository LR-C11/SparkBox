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
} from "./ebook-sync"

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
  const runBatchKv = (cbKv) => {
    if (!kvKeys.length) return cbKv()
    let pos = 0
    const nextBatch = () => {
      if (pos >= kvKeys.length) return cbKv()
      const end = Math.min(kvKeys.length, pos + 8)
      let left = end - pos
      const tick = () => {
        if (--left <= 0) nextBatch()
      }
      for (let i = pos; i < end; i++) removeKey(kvKeys[i], tick)
      pos = end
    }
    nextBatch()
  }
  const runDel = (extra) => {
    const uniq = []
    const all = uris.concat(extra || [])
    for (let i = 0; i < all.length; i++) if (all[i] && uniq.indexOf(all[i]) < 0) uniq.push(all[i])
    const delFiles = () => {
      if (!uniq.length) return done(true)
      let pos = 0
      const nextBatch = () => {
        if (pos >= uniq.length) return done(true)
        const end = Math.min(uniq.length, pos + 8)
        let left = end - pos
        const fin = () => {
          if (--left <= 0) nextBatch()
        }
        for (let i = pos; i < end; i++) {
          try {
            file.delete({uri: uniq[i], success: fin, fail: fin})
          } catch (e) {
            fin()
          }
        }
        pos = end
      }
      nextBatch()
    }
    runBatchKv(delFiles)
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

export function updateEbookProgress(id, chapterIdx, progress, cb) {
  getJson(EBOOK_INDEX_KEY, null, (arr) => {
    if (!Array.isArray(arr)) {
      if (typeof cb === "function") cb(false)
      return
    }
    let changed = false
    const next = arr.map((item) => {
      if (!item || item.id !== id) return item
      changed = true
      return Object.assign({}, item, {
        chapterIdx: Math.max(0, Number(chapterIdx) || 0),
        progress: Math.max(0, Math.min(100, Number(progress) || 0))
      })
    })
    if (!changed) {
      if (typeof cb === "function") cb(false)
      return
    }
    setJson(EBOOK_INDEX_KEY, next, (ok) => {
      if (typeof cb === "function") cb(!!ok)
    })
  })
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
