import file from "@system.file"
import {getJson, setJson, getRaw, setRaw, removeKey} from "./storage"

export const EBOOK_INDEX_KEY = "ebook_index"
export const MAX_EBOOKS = 12

export function sanitizeText(raw) {
  return String(raw || "")
    .replace(/\uFEFF/g, "")
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
}

// -- Fast ~-LZ77 Decompressor + UTF-8 Byte XOR FEC (Zero external deps) --
function lzCharIdx(c) {
  if (c < 35 || c > 125 || c === 92) return -1
  return c > 92 ? c - 36 : c - 35
}

export function lzDecompress(enc) {
  const s = String(enc || "")
  if (s.indexOf("~") < 0) return s
  const out = []
  const n = s.length
  let i = 0
  while (i < n) {
    const ch = s.charCodeAt(i)
    if (ch === 126 && i + 1 < n) {
      if (s.charCodeAt(i + 1) === 126) {
        out.push("~")
        i += 2
        continue
      }
      if (i + 3 < n) {
        const a = lzCharIdx(s.charCodeAt(i + 1))
        const b = lzCharIdx(s.charCodeAt(i + 2))
        const l = lzCharIdx(s.charCodeAt(i + 3))
        if (a >= 0 && b >= 0 && l >= 0) {
          const dist = a * 90 + b + 1
          const len = l + 2
          const start = out.length - dist
          if (start >= 0) {
            for (let k = 0; k < len; k++) out.push(out[start + k])
            i += 4
            continue
          }
        }
      }
    }
    if (ch >= 0xd800 && ch <= 0xdbff && i + 1 < n) {
      const lo = s.charCodeAt(i + 1)
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        out.push(s.slice(i, i + 2))
        i += 2
        continue
      }
    }
    out.push(s.charAt(i))
    i++
  }
  return out.join("")
}

function strToUtf8(s) {
  const bytes = []
  for (let i = 0; i < s.length; i++) {
    let cp = s.charCodeAt(i)
    if (cp >= 0xd800 && cp <= 0xdbff && i + 1 < s.length) {
      const lo = s.charCodeAt(i + 1)
      if (lo >= 0xdc00 && lo <= 0xdfff) {
        cp = ((cp - 0xd800) << 10) + (lo - 0xdc00) + 0x10000
        i++
      }
    }
    if (cp < 0x80) {
      bytes.push(cp)
    } else if (cp < 0x800) {
      bytes.push(0xc0 | (cp >> 6), 0x80 | (cp & 0x3f))
    } else if (cp < 0x10000) {
      bytes.push(0xe0 | (cp >> 12), 0x80 | ((cp >> 6) & 0x3f), 0x80 | (cp & 0x3f))
    } else {
      bytes.push(
        0xf0 | (cp >> 18),
        0x80 | ((cp >> 12) & 0x3f),
        0x80 | ((cp >> 6) & 0x3f),
        0x80 | (cp & 0x3f)
      )
    }
  }
  return bytes
}

function utf8ToStr(arr, off, len) {
  const out = []
  const end = Math.min(arr.length, off + len)
  let i = off
  while (i < end) {
    const b0 = arr[i++] & 0xff
    if (b0 < 0x80) {
      out.push(String.fromCharCode(b0))
    } else if ((b0 & 0xe0) === 0xc0 && i < end) {
      const b1 = arr[i++] & 0x3f
      out.push(String.fromCharCode(((b0 & 0x1f) << 6) | b1))
    } else if ((b0 & 0xf0) === 0xe0 && i + 1 < end) {
      const b1 = arr[i++] & 0x3f
      const b2 = arr[i++] & 0x3f
      out.push(String.fromCharCode(((b0 & 0x0f) << 12) | (b1 << 6) | b2))
    } else if ((b0 & 0xf8) === 0xf0 && i + 2 < end) {
      const b1 = arr[i++] & 0x3f
      const b2 = arr[i++] & 0x3f
      const b3 = arr[i++] & 0x3f
      const cp = (((b0 & 0x07) << 18) | (b1 << 12) | (b2 << 6) | b3) - 0x10000
      out.push(String.fromCharCode(0xd800 + (cp >> 10), 0xdc00 + (cp & 0x3ff)))
    }
  }
  return out.join("")
}

const B64_CHARS = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"
function b64ToBytes(b64) {
  const s = String(b64 || "")
  const out = []
  let buf = 0
  let bits = 0
  for (let i = 0; i < s.length; i++) {
    const ch = s.charAt(i)
    if (ch === "=") break
    const v = B64_CHARS.indexOf(ch)
    if (v < 0) continue
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      out.push((buf >> bits) & 0xff)
    }
  }
  return out
}

function xorRecoverInto(store, fecList, onRecovered) {
  if (!Array.isArray(fecList) || fecList.length === 0) return false
  let any = false
  let progress = true
  while (progress) {
    progress = false
    for (let fi = fecList.length - 1; fi >= 0; fi--) {
      const blk = fecList[fi]
      let missCnt = 0
      let missIdx = -1
      for (let j = blk.s; j < blk.s + blk.n; j++) {
        if (store[j] === undefined) {
          missCnt++
          missIdx = j
        }
      }
      if (missCnt === 0) {
        fecList.splice(fi, 1)
        continue
      }
      if (missCnt !== 1) continue
      const acc = b64ToBytes(blk.p)
      for (let j = blk.s; j < blk.s + blk.n; j++) {
        if (j === missIdx) continue
        const bytes = strToUtf8(String(store[j] || ""))
        const bl = bytes.length
        const need = bl + 2
        while (acc.length < need) acc.push(0)
        acc[0] ^= (bl >> 8) & 0xff
        acc[1] ^= bl & 0xff
        for (let k = 0; k < bl; k++) acc[k + 2] ^= bytes[k]
      }
      if (acc.length >= 2) {
        const recLen = ((acc[0] & 0xff) << 8) | (acc[1] & 0xff)
        if (recLen >= 0 && recLen + 2 <= acc.length) {
          const recStr = utf8ToStr(acc, 2, recLen)
          store[missIdx] = recStr
          if (typeof onRecovered === "function") onRecovered(missIdx, recStr)
          fecList.splice(fi, 1)
          any = true
          progress = true
        }
      }
    }
  }
  return any
}

export function chapterUriFor(bookId, chIdx) {
  const safe = String(bookId || "book").replace(/[^a-zA-Z0-9_-]/g, "")
  return `internal://files/eb_${safe}_c${chIdx}.txt`
}

export function tocUriFor(bookId) {
  const safe = String(bookId || "book").replace(/[^a-zA-Z0-9_-]/g, "")
  return `internal://files/eb_${safe}_toc.txt`
}

export function chapterStorageKey(bookId, chIdx) {
  return `ebook_ch_${bookId}_${chIdx}`
}

export function tocStorageKey(bookId) {
  return `ebook_toc_${bookId}`
}

export function addSyncedIndex(ranges, idx) {
  const n = Number(idx)
  if (isNaN(n) || n < 0) return Array.isArray(ranges) ? ranges.slice() : []
  const arr = []
  if (Array.isArray(ranges)) {
    for (let i = 0; i < ranges.length; i++) {
      const r = ranges[i]
      if (Array.isArray(r) && r.length >= 2) arr.push([Number(r[0]), Number(r[1])])
    }
  }
  arr.push([n, n])
  arr.sort((a, b) => a[0] - b[0])
  const merged = []
  for (let i = 0; i < arr.length; i++) {
    const cur = arr[i]
    if (merged.length === 0 || cur[0] > merged[merged.length - 1][1] + 1) {
      merged.push([cur[0], cur[1]])
    } else if (cur[1] > merged[merged.length - 1][1]) {
      merged[merged.length - 1][1] = cur[1]
    }
  }
  return merged
}

export function countSyncedRanges(ranges) {
  if (!Array.isArray(ranges)) return 0
  let sum = 0
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i]
    if (Array.isArray(r) && r.length >= 2 && r[1] >= r[0]) sum += r[1] - r[0] + 1
  }
  return sum
}

export function parseTocText(raw) {
  const map = {}
  const lines = sanitizeText(raw).split("\n")
  for (let i = 0; i < lines.length; i++) {
    const ln = lines[i]
    if (!ln) continue
    const tab = ln.indexOf("\t")
    if (tab > 0) {
      const idx = Number(ln.slice(0, tab))
      const title = ln.slice(tab + 1).trim()
      if (!isNaN(idx) && idx >= 0 && title) map[idx] = title
    }
  }
  return map
}

export function readBookToc(bookMeta, cb) {
  if (!bookMeta) {
    if (typeof cb === "function") cb({})
    return
  }
  if (Array.isArray(bookMeta.chapters) && bookMeta.chapters.length > 0 && !bookMeta.tocUri) {
    const map = {}
    for (let i = 0; i < bookMeta.chapters.length; i++) {
      map[i] = (bookMeta.chapters[i] && bookMeta.chapters[i].title) || `第 ${i + 1} 章`
    }
    if (typeof cb === "function") cb(map)
    return
  }
  const fallbackRead = () => {
    getRaw(tocStorageKey(bookMeta.id), "", (txt) => {
      if (typeof cb === "function") cb(parseTocText(txt))
    })
  }
  const uri = bookMeta.tocUri || (bookMeta.id ? tocUriFor(bookMeta.id) : "")
  if (!uri || bookMeta.tocStorageFallback) {
    fallbackRead()
    return
  }
  try {
    file.readText({
      uri,
      encoding: "UTF-8",
      success(data) {
        const text = data && typeof data.text === "string" ? data.text : ""
        if (text) {
          if (typeof cb === "function") cb(parseTocText(text))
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

export function writeSingleChapter(bookId, chIdx, bodyText, cb) {
  const uri = chapterUriFor(bookId, chIdx)
  const clean = sanitizeText(bodyText)
  try {
    file.writeText({
      uri,
      text: clean,
      encoding: "UTF-8",
      append: false,
      success() {
        if (typeof cb === "function") cb(true, uri, false)
      },
      fail() {
        setRaw(chapterStorageKey(bookId, chIdx), clean, (ok) => {
          if (typeof cb === "function") cb(!!ok, "", true)
        })
      }
    })
  } catch (e) {
    setRaw(chapterStorageKey(bookId, chIdx), clean, (ok) => {
      if (typeof cb === "function") cb(!!ok, "", true)
    })
  }
}

export function mergeAndWriteBookToc(bookId, existingMeta, incomingMap, cb) {
  readBookToc(existingMeta || {id: bookId, tocUri: tocUriFor(bookId)}, (oldMap) => {
    const merged = Object.assign({}, oldMap || {}, incomingMap || {})
    const keys = Object.keys(merged)
      .map((k) => Number(k))
      .filter((n) => !isNaN(n) && n >= 0)
      .sort((a, b) => a - b)
    const lines = []
    for (let i = 0; i < keys.length; i++) {
      const k = keys[i]
      const t = String(merged[k] || "")
        .replace(/[\r\n\t]+/g, " ")
        .trim()
        .slice(0, 28)
      if (t) lines.push(`${k}\t${t}`)
    }
    const text = lines.join("\n")
    const uri = tocUriFor(bookId)
    try {
      file.writeText({
        uri,
        text,
        encoding: "UTF-8",
        append: false,
        success() {
          if (typeof cb === "function") cb(true, uri, false, keys.length)
        },
        fail() {
          setRaw(tocStorageKey(bookId), text, (ok) => {
            if (typeof cb === "function") cb(!!ok, "", true, keys.length)
          })
        }
      })
    } catch (e) {
      setRaw(tocStorageKey(bookId), text, (ok) => {
        if (typeof cb === "function") cb(!!ok, "", true, keys.length)
      })
    }
  })
}

export function getEbookMetaById(id, cb) {
  getJson(EBOOK_INDEX_KEY, null, (arr) => {
    const list = Array.isArray(arr) ? arr : []
    for (let i = 0; i < list.length; i++) {
      if (list[i] && list[i].id === id) {
        if (typeof cb === "function") cb(list[i])
        return
      }
    }
    if (typeof cb === "function") cb(null)
  })
}

function isInSyncedRanges(ranges, idx) {
  if (!Array.isArray(ranges)) return false
  for (let i = 0; i < ranges.length; i++) {
    const r = ranges[i]
    if (Array.isArray(r) && idx >= r[0] && idx <= r[1]) return true
  }
  return false
}

function cleanupEvictedBook(evicted) {
  if (!evicted || !evicted.id) return
  const safeId = String(evicted.id).replace(/[^a-zA-Z0-9_-]/g, "")
  removeKey("ebook_body_" + evicted.id)
  removeKey(tocStorageKey(evicted.id))
  if (!safeId) return
  const pfx = `internal://files/eb_${safeId}_`
  try {
    file.list({
      uri: "internal://files",
      success(d) {
        const list = d && Array.isArray(d.fileList) ? d.fileList : []
        const targets = list.map((x) => x && x.uri).filter((u) => u && String(u).indexOf(pfx) === 0)
        let pos = 0
        const next = () => {
          if (pos >= targets.length) return
          const end = Math.min(targets.length, pos + 8)
          let left = end - pos
          const fin = () => {
            if (--left <= 0) next()
          }
          for (let i = pos; i < end; i++) {
            try {
              file.delete({uri: targets[i], success: fin, fail: fin})
            } catch (e) {
              fin()
            }
          }
          pos = end
        }
        next()
      }
    })
  } catch (e) {}
}

export function upsertEbookMeta(meta, cb) {
  getJson(EBOOK_INDEX_KEY, null, (arr) => {
    const list = Array.isArray(arr) ? arr.slice() : []
    const filtered = list.filter((x) => x && x.id !== meta.id)
    filtered.unshift(meta)
    const evicted = filtered.slice(MAX_EBOOKS)
    for (let i = 0; i < evicted.length; i++) cleanupEvictedBook(evicted[i])
    setJson(EBOOK_INDEX_KEY, filtered.slice(0, MAX_EBOOKS), (ok) => {
      if (typeof cb === "function") cb(!!ok, filtered)
    })
  })
}

let ebSession = null
let lastDoneTx = ""
let restoringTx = ""
let pendingMsgs = []
let pendingCtx = null

function saveActiveSess(sess) {
  if (!sess) return
  try {
    setJson("eb_active_sess", {
      tx: sess.tx,
      id: sess.id,
      title: sess.title,
      turbo: !!sess.turbo,
      rangeStart: sess.rangeStart,
      rangeEnd: sess.rangeEnd,
      tocDone: !!sess.tocDone,
      meta: sess.meta,
      ts: Date.now()
    })
  } catch (e) {}
}

export function findMissingSeqs(store, tot, isArr) {
  const miss = []
  for (let i = 0; i < tot && miss.length < 16; i++) {
    if (isArr ? store[i] === undefined : !store[i]) miss.push(i)
  }
  return miss
}

function enqueueEbMsg(sess, msg, ctx, front) {
  if (!sess || !Array.isArray(sess.queue) || sess.queue.length >= 120) return
  const op = msg && msg.op
  if (op === "eb_ch" || op === "eb_toc" || op === "eb_fec") {
    for (let i = 0; i < sess.queue.length; i++) {
      const qm = sess.queue[i].msg
      if (qm && qm.op === op && qm.k === msg.k && qm.c === msg.c && qm.seq === msg.seq && qm.s === msg.s) return
    }
  }
  if (front) sess.queue.unshift({msg, ctx})
  else sess.queue.push({msg, ctx})
}

function flushPartialToc(sess, ctx) {
  if (!sess || sess.tocDone || sess.busy) return false
  if (Object.keys(sess.tocMap).length === 0) return false
  sess.busy = true
  mergeAndWriteBookToc(sess.id, sess.meta, sess.tocMap, (ok, tocUri, tocFallback, tocCnt) => {
    if (ok) {
      sess.meta.tocReady = true
      sess.meta.tocUri = tocUri || ""
      sess.meta.tocStorageFallback = !!tocFallback
      sess.meta.tocCount = tocCnt || sess.meta.tocCount
      sess.meta.updatedAt = Date.now()
    }
    upsertEbookMeta(sess.meta, () => {
      sess.busy = false
      sess.tocDone = true
      sess.tocMap = {}
      saveActiveSess(sess)
      drainEbQueue(sess)
    })
  })
  return true
}

function setUiThrottled(sess, setUi, label, sub, prog) {
  const now = Date.now()
  if (sess && sess.turbo && now - (sess.lastUiAt || 0) < 350) return
  if (sess) sess.lastUiAt = now
  setUi("syncing", label, sub, prog, sess ? sess.title : "电子书")
}

function drainEbQueue(sess) {
  if (!sess || sess !== ebSession || sess.busy || sess.metaLoading || sess.draining) return
  if (!sess.queue || sess.queue.length === 0) return
  sess.draining = true
  while (ebSession === sess && !sess.busy && !sess.metaLoading && sess.queue.length > 0) {
    const item = sess.queue.shift()
    handleEbookMessage(item.msg, item.ctx)
  }
  sess.draining = false
}

function tryRestoreSession(msg, ctx, k, c) {
  const tx = String(msg.tx || "")
  const label = k === "toc" ? "极速同步目录" : "极速导入正文"
  const sub = k === "ch" ? `正在同步第 ${c + 1} 章...` : "正在接收电子书..."
  ctx.setUi("syncing", label, sub, 5, "电子书")
  pendingMsgs.push(msg)
  pendingCtx = ctx
  if (restoringTx === tx) return
  restoringTx = tx
  getJson("eb_active_sess", null, (saved) => {
    const queued = pendingMsgs.slice()
    const qCtx = pendingCtx || ctx
    pendingMsgs = []
    restoringTx = ""
    // Never clobber a newer live session that arrived while getJson was in flight!
    if (ebSession && ebSession.tx !== tx) {
      qCtx.sendPacket({op: "eb_ack", tx, k, c, ok: false, err: "no_sess"})
      return
    }
    if (saved && saved.tx === tx && saved.meta && Date.now() - (Number(saved.ts) || 0) < 120000) {
      const doneMap = {}
      const sRanges = Array.isArray(saved.meta.syncedRanges) ? saved.meta.syncedRanges : []
      for (let r = 0; r < sRanges.length; r++) {
        const seg = sRanges[r]
        if (Array.isArray(seg) && seg.length >= 2) {
          for (let j = Number(seg[0]); j <= Number(seg[1]); j++) doneMap[j] = true
        }
      }
      ebSession = {
        tx: saved.tx,
        id: saved.id,
        title: saved.title || "电子书",
        turbo: !!saved.turbo,
        chSinceFlush: 0,
        dirtyMeta: false,
        rangeStart: Number(saved.rangeStart) || 0,
        rangeEnd: Number(saved.rangeEnd) || 1,
        meta: saved.meta,
        tocMap: {},
        tocReceived: {},
        tocRaw: {},
        tocFec: [],
        tocKnown: {},
        tocExtra: {},
        tocTotal: 0,
        tocDone: !!saved.tocDone,
        chIdx: -1,
        chParts: [],
        chFec: [],
        chZip: false,
        chRecv: 0,
        chTotal: 0,
        chDoneMap: doneMap,
        missedCh: {},
        busy: false,
        metaLoading: false,
        queue: [],
        draining: false,
        lastUiAt: 0,
        pendingAck: null,
        updatedAt: Date.now()
      }
      for (let i = 0; i < queued.length; i++) {
        handleEbookMessage(queued[i], qCtx)
      }
      return
    }
    qCtx.setAwake(false)
    qCtx.setUi("waiting_file", "已连接 AstroBox", "等待重新握手同步...", 0, "电子书")
    qCtx.sendPacket({op: "eb_ack", tx, k, c, ok: false, err: "no_sess"})
  })
}

export function handleEbookMessage(msg, ctx) {
  const op = msg && msg.op
  if (op !== "eb_init" && op !== "eb_chk" && op !== "eb_toc" && op !== "eb_ch" && op !== "eb_fec" && op !== "eb_done") return false
  const sendPacket = ctx.sendPacket
  const setAwake = ctx.setAwake
  const setUi = ctx.setUi
  const onSummary = ctx.onSummary

  const applyTocPayload = (sess, seq, offset, list) => {
    for (let i = 0; i < list.length; i++) {
      const t = sanitizeText(list[i] || "").trim().slice(0, 28)
      if (t) {
        sess.tocMap[offset + i] = t
        sess.tocKnown[offset + i] = true
        delete sess.tocExtra[offset + i]
      }
    }
    sess.tocReceived[seq] = true
    sess.tocRaw[seq] = `${offset}\n${list.join("\n")}`
  }

  const commitToc = (sess, tx, seq) => {
    sess.busy = true
    mergeAndWriteBookToc(sess.id, sess.meta, sess.tocMap, (ok, tocUri, tocFallback, tocCnt) => {
      if (!ok) {
        sess.busy = false
        sendPacket({op: "eb_ack", tx, k: "toc", seq, ok: false})
        drainEbQueue(sess)
        return
      }
      sess.meta.tocReady = true
      sess.meta.tocUri = tocUri || ""
      sess.meta.tocStorageFallback = !!tocFallback
      sess.meta.tocCount = tocCnt || sess.meta.tocCount
      sess.meta.updatedAt = Date.now()
      upsertEbookMeta(sess.meta, (metaOk) => {
        sess.busy = false
        sess.tocDone = true
        sess.tocMap = {}
        sess.tocRaw = {}
        sess.tocFec = []
        saveActiveSess(sess)
        const pAck = sess.pendingAck
        sess.pendingAck = null
        sendPacket({op: "eb_ack", tx, k: "toc", seq, done: true, ok: !!metaOk})
        if (pAck && pAck.seq !== seq) sendPacket(pAck)
        setUi("syncing", sess.turbo ? "强制极速导入正文" : "阶段 2/2 导入正文", `目录已就绪（${sess.meta.tocCount}章），开始导入正文`, 0, sess.title)
        drainEbQueue(sess)
      })
    })
  }

  const commitChapter = (sess, c, tx, seq) => {
    const rawJoined = sess.chParts.join("")
    const body = sanitizeText(sess.chZip ? lzDecompress(rawJoined) : rawJoined)
    sess.chParts = []
    sess.chFec = []
    sess.chZip = false
    sess.busy = true
    writeSingleChapter(sess.id, c, body, (ok) => {
      if (!ok) {
        sess.busy = false
        sendPacket({op: "eb_ack", tx, k: "ch", c, seq, ok: false})
        drainEbQueue(sess)
        return
      }
      const wasSynced = isInSyncedRanges(sess.meta.syncedRanges, c)
      sess.meta.syncedRanges = addSyncedIndex(sess.meta.syncedRanges, c)
      sess.meta.syncedCount = countSyncedRanges(sess.meta.syncedRanges)
      if (!wasSynced) sess.meta.length = (sess.meta.length || 0) + body.length
      sess.meta.updatedAt = Date.now()
      const finishCh = () => {
        sess.busy = false
        sess.chDoneMap[c] = true
        const pAck = sess.pendingAck
        sess.pendingAck = null
        sendPacket({op: "eb_ack", tx, k: "ch", c, seq, done: true, ok: true})
        if (pAck && (pAck.c !== c || pAck.seq !== seq)) sendPacket(pAck)
        const span = Math.max(1, sess.rangeEnd - sess.rangeStart)
        const doneInSpan = Math.max(1, Math.min(span, c - sess.rangeStart + 1))
        setUiThrottled(sess, setUi, sess.turbo ? "强制极速导入正文" : "阶段 2/2 导入正文", `已导入第 ${c + 1} 章（${doneInSpan}/${span}）`, Math.min(99, Math.round((doneInSpan / span) * 100)))
        drainEbQueue(sess)
      }
      if (sess.turbo && c > sess.rangeStart && c + 1 < sess.rangeEnd && sess.chSinceFlush < 4) {
        sess.chSinceFlush++
        sess.dirtyMeta = true
        finishCh()
      } else {
        upsertEbookMeta(sess.meta, () => {
          sess.chSinceFlush = 0
          sess.dirtyMeta = false
          saveActiveSess(sess)
          finishCh()
        })
      }
    })
  }

  if (op === "eb_init") {
    const tx = String(msg.tx || "")
    const id = String(msg.id || "eb_" + Date.now())
    if (!tx) return true
    setAwake(true)
    if (ebSession && ebSession.tx === tx) {
      if (msg.tb) ebSession.turbo = true
      sendPacket({op: "eb_ack", tx, k: "init", seq: 0, ok: true, tb: true})
      return true
    }
    const rangeStart = Math.max(0, Number(msg.s) || 0)
    const totalChapters = Math.max(1, Number(msg.n) || 1)
    const rangeEnd = Math.max(rangeStart, Math.min(totalChapters, Number(msg.e) || totalChapters))
    const initTitle = String(msg.t || "未命名电子书").slice(0, 32)
    const initExt = String(msg.ext || "txt").slice(0, 10)
    const meta = {
      id,
      title: initTitle,
      ext: initExt,
      totalChapters,
      tocCount: 0,
      tocReady: false,
      tocUri: "",
      tocStorageFallback: false,
      syncedRanges: [],
      syncedCount: 0,
      length: 0,
      chapterIdx: 0,
      progress: 0,
      updatedAt: Date.now()
    }
    ebSession = {
      tx,
      id,
      title: initTitle,
      turbo: !!msg.tb,
      chSinceFlush: 0,
      dirtyMeta: false,
      rangeStart,
      rangeEnd,
      meta,
      tocMap: {},
      tocReceived: {},
      tocRaw: {},
      tocFec: [],
      tocKnown: {},
      tocExtra: {},
      tocTotal: 0,
      tocDone: false,
      chIdx: -1,
      chParts: [],
      chFec: [],
      chZip: false,
      chRecv: 0,
      chTotal: 0,
      chDoneMap: {},
      missedCh: {},
      busy: false,
      metaLoading: true,
      queue: [],
      draining: false,
      lastUiAt: 0,
      pendingAck: null,
      updatedAt: Date.now()
    }
    const sess = ebSession
    setUi("syncing", sess.turbo ? "强制极速同步" : "阶段 1/2 同步目录", "正在接收书籍目录...", 2, sess.meta.title)
    if (sess.turbo) {
      // Reply immediately (0ms) so handshake never waits on flash read; early packets queue safely via metaLoading
      sendPacket({op: "eb_ack", tx, k: "init", seq: 0, ok: true, tb: true})
    }
    getEbookMetaById(id, (existing) => {
      if (ebSession !== sess) return
      if (existing && typeof existing === "object") {
        sess.meta.totalChapters = Math.max(totalChapters, Number(existing.totalChapters) || 0)
        sess.meta.tocCount = Number(existing.tocCount) || 0
        sess.meta.tocReady = !!existing.tocReady
        sess.meta.tocUri = existing.tocUri || ""
        sess.meta.tocStorageFallback = !!existing.tocStorageFallback
        if (Array.isArray(existing.syncedRanges)) {
          sess.meta.syncedRanges = existing.syncedRanges.slice()
          sess.meta.syncedCount = countSyncedRanges(sess.meta.syncedRanges)
        }
        sess.meta.length = Math.max(sess.meta.length, Number(existing.length) || 0)
        sess.meta.chapterIdx = Number(existing.chapterIdx) || 0
        sess.meta.progress = Number(existing.progress) || 0
      }
      saveActiveSess(sess)
      // Always finish upsertEbookMeta before draining queue to eliminate concurrent ebook_index write races
      upsertEbookMeta(sess.meta, (ok) => {
        if (ebSession !== sess) return
        sess.metaLoading = false
        if (!sess.turbo) {
          sendPacket({op: "eb_ack", tx, k: "init", seq: 0, ok: !!ok, tb: true})
        }
        drainEbQueue(sess)
      })
    })
    return true
  }

  if (op === "eb_chk") {
    const tx = String(msg.tx || "")
    const k = String(msg.k || "ch")
    const c = Number(msg.c) || 0
    const tot = Math.max(1, Number(msg.tot) || 1)
    if (!tx) return true
    setAwake(true)
    if (!ebSession || ebSession.tx !== tx) {
      tryRestoreSession(msg, ctx, k, c)
      return true
    }
    if (ebSession.busy || ebSession.metaLoading) return true
    if (k === "toc") {
      if (ebSession.tocDone) sendPacket({op: "eb_ack", tx, k: "toc", seq: tot - 1, done: true, ok: true})
      else sendPacket({op: "eb_ack", tx, k: "toc", ok: true, done: false, miss: findMissingSeqs(ebSession.tocReceived, tot, false).join(",")})
      return true
    }
    if (ebSession.chDoneMap[c]) {
      sendPacket({op: "eb_ack", tx, k: "ch", c, done: true, ok: true})
    } else if (ebSession.chIdx !== c) {
      sendPacket({op: "eb_ack", tx, k: "ch", c, ok: true, done: false, miss: findMissingSeqs([], tot, true).join(",")})
    } else {
      sendPacket({op: "eb_ack", tx, k: "ch", c, ok: true, done: false, miss: findMissingSeqs(ebSession.chParts, tot, true).join(",")})
    }
    return true
  }

  if (op === "eb_toc") {
    const tx = String(msg.tx || "")
    const seq = Number(msg.seq)
    const tot = Math.max(1, Number(msg.tot) || 1)
    if (!tx || isNaN(seq) || seq < 0 || seq >= tot) return true
    setAwake(true)
    if (!ebSession || ebSession.tx !== tx) {
      tryRestoreSession(msg, ctx, "toc", 0)
      return true
    }
    ebSession.updatedAt = Date.now()
    if (ebSession.metaLoading) {
      enqueueEbMsg(ebSession, msg, ctx)
      return true
    }
    if (ebSession.tocDone) {
      sendPacket({op: "eb_ack", tx, k: "toc", seq, done: true, ok: true})
      return true
    }
    if (ebSession.busy) {
      if (ebSession.tocReceived[seq]) {
        ebSession.pendingAck = {op: "eb_ack", tx, k: "toc", seq, done: true, ok: true}
      } else {
        enqueueEbMsg(ebSession, msg, ctx)
      }
      return true
    }
    if (ebSession.tocTotal > 0 && ebSession.tocTotal !== tot) {
      ebSession.tocMap = {}
      ebSession.tocReceived = {}
      ebSession.tocRaw = {}
      ebSession.tocFec = []
    }
    const offset = Math.max(0, Number(msg.o) || 0)
    const list = Array.isArray(msg.l) ? msg.l : []
    applyTocPayload(ebSession, seq, offset, list)
    ebSession.tocTotal = tot
    xorRecoverInto(ebSession.tocRaw, ebSession.tocFec, (rSeq, rStr) => {
      const nl = rStr.indexOf("\n")
      const rOff = nl >= 0 ? Math.max(0, Number(rStr.slice(0, nl)) || 0) : 0
      const rList = nl >= 0 ? rStr.slice(nl + 1).split("\n") : []
      applyTocPayload(ebSession, rSeq, rOff, rList)
    })
    const recvCnt = Object.keys(ebSession.tocReceived).length

    if (recvCnt < tot) {
      if (!msg.q || msg.f || recvCnt === 1 || recvCnt % 4 === 0) {
        setUiThrottled(ebSession, setUi, ebSession.turbo ? "强制极速同步目录" : "阶段 1/2 同步目录", `目录 ${recvCnt}/${tot}`, Math.min(99, Math.round((recvCnt / tot) * 100)))
      }
      if (!msg.q) {
        sendPacket({op: "eb_ack", tx, k: "toc", seq, ok: true})
      } else if (msg.f || seq === tot - 1) {
        sendPacket({op: "eb_ack", tx, k: "toc", seq, ok: true, done: false, miss: findMissingSeqs(ebSession.tocReceived, tot, false).join(",")})
      }
      return true
    }

    commitToc(ebSession, tx, seq)
    return true
  }

  if (op === "eb_fec") {
    const tx = String(msg.tx || "")
    const k = String(msg.k || "ch")
    const c = Number(msg.c) || 0
    const sIdx = Number(msg.s)
    const nCnt = Math.max(2, Number(msg.n) || 2)
    const tot = Math.max(1, Number(msg.tot) || 1)
    const pStr = String(msg.p || "")
    if (!tx || isNaN(sIdx) || sIdx < 0 || !pStr) return true
    setAwake(true)
    if (!ebSession || ebSession.tx !== tx) {
      tryRestoreSession(msg, ctx, k, c)
      return true
    }
    ebSession.updatedAt = Date.now()
    if (ebSession.metaLoading) {
      enqueueEbMsg(ebSession, msg, ctx)
      return true
    }
    if (k === "toc") {
      if (ebSession.tocDone) return true
      if (ebSession.busy) {
        enqueueEbMsg(ebSession, msg, ctx)
        return true
      }
      if (ebSession.tocTotal > 0 && ebSession.tocTotal !== tot) {
        ebSession.tocMap = {}
        ebSession.tocReceived = {}
        ebSession.tocRaw = {}
        ebSession.tocFec = []
      }
      ebSession.tocTotal = tot
      ebSession.tocFec.push({s: sIdx, n: nCnt, p: pStr})
      xorRecoverInto(ebSession.tocRaw, ebSession.tocFec, (rSeq, rStr) => {
        const nl = rStr.indexOf("\n")
        const rOff = nl >= 0 ? Math.max(0, Number(rStr.slice(0, nl)) || 0) : 0
        const rList = nl >= 0 ? rStr.slice(nl + 1).split("\n") : []
        applyTocPayload(ebSession, rSeq, rOff, rList)
      })
      if (Object.keys(ebSession.tocReceived).length >= tot) {
        commitToc(ebSession, tx, tot - 1)
      }
      return true
    }
    // k === "ch"
    if (ebSession.chDoneMap[c]) return true
    if (ebSession.busy) {
      if (ebSession.chIdx !== c) enqueueEbMsg(ebSession, msg, ctx)
      return true
    }
    if (!ebSession.tocDone && Object.keys(ebSession.tocMap).length > 0) {
      enqueueEbMsg(ebSession, msg, ctx, true)
      flushPartialToc(ebSession, ctx)
      return true
    }
    if (ebSession.chIdx !== c || ebSession.chTotal !== tot) {
      if (ebSession.chIdx >= 0 && ebSession.chIdx !== c && !ebSession.chDoneMap[ebSession.chIdx] && ebSession.chRecv > 0) {
        if (!ebSession.missedCh) ebSession.missedCh = {}
        ebSession.missedCh[ebSession.chIdx] = true
      }
      ebSession.chIdx = c
      ebSession.chParts = new Array(tot)
      ebSession.chFec = []
      ebSession.chZip = !!msg.z
      ebSession.chRecv = 0
      ebSession.chTotal = tot
    }
    if (msg.z) ebSession.chZip = true
    if (msg.t && !ebSession.tocKnown[c]) {
      const ct = sanitizeText(msg.t).trim().slice(0, 28)
      if (ct) ebSession.tocExtra[c] = ct
    }
    ebSession.chFec.push({s: sIdx, n: nCnt, p: pStr})
    xorRecoverInto(ebSession.chParts, ebSession.chFec, () => {
      ebSession.chRecv++
    })
    if (ebSession.chRecv >= tot) {
      if (ebSession.missedCh) delete ebSession.missedCh[c]
      commitChapter(ebSession, c, tx, tot - 1)
    }
    return true
  }

  if (op === "eb_ch") {
    const tx = String(msg.tx || "")
    const c = Number(msg.c)
    const seq = Number(msg.seq)
    const tot = Math.max(1, Number(msg.tot) || 1)
    if (!tx || isNaN(c) || c < 0 || isNaN(seq) || seq < 0 || seq >= tot) return true
    setAwake(true)
    if (!ebSession || ebSession.tx !== tx) {
      tryRestoreSession(msg, ctx, "ch", c)
      return true
    }
    ebSession.updatedAt = Date.now()
    if (ebSession.metaLoading) {
      enqueueEbMsg(ebSession, msg, ctx)
      return true
    }
    if (ebSession.chDoneMap[c]) {
      sendPacket({op: "eb_ack", tx, k: "ch", c, seq, done: true, ok: true})
      return true
    }
    if (ebSession.busy) {
      if (ebSession.chIdx === c) {
        ebSession.pendingAck = {op: "eb_ack", tx, k: "ch", c, seq, done: true, ok: true}
      } else {
        enqueueEbMsg(ebSession, msg, ctx)
      }
      return true
    }
    if (!ebSession.tocDone && Object.keys(ebSession.tocMap).length > 0) {
      enqueueEbMsg(ebSession, msg, ctx, true)
      flushPartialToc(ebSession, ctx)
      return true
    }
    if (ebSession.chIdx !== c || ebSession.chTotal !== tot) {
      if (ebSession.chIdx >= 0 && ebSession.chIdx !== c && !ebSession.chDoneMap[ebSession.chIdx] && ebSession.chRecv > 0) {
        if (!ebSession.missedCh) ebSession.missedCh = {}
        ebSession.missedCh[ebSession.chIdx] = true
      }
      ebSession.chIdx = c
      ebSession.chParts = new Array(tot)
      ebSession.chFec = []
      ebSession.chZip = !!msg.z
      ebSession.chRecv = 0
      ebSession.chTotal = tot
    }
    if (msg.z) ebSession.chZip = true
    if (msg.t && !ebSession.tocKnown[c]) {
      const ct = sanitizeText(msg.t).trim().slice(0, 28)
      if (ct) ebSession.tocExtra[c] = ct
    }
    if (ebSession.chParts[seq] === undefined) {
      ebSession.chParts[seq] = String(msg.b || "")
      ebSession.chRecv++
    }
    if (ebSession.chFec.length > 0 && ebSession.chRecv < tot) {
      xorRecoverInto(ebSession.chParts, ebSession.chFec, () => {
        ebSession.chRecv++
      })
    }
    if (ebSession.chRecv < tot) {
      if (ebSession.chRecv === 1 || ebSession.chRecv % 4 === 0 || msg.f) {
        const span = Math.max(1, ebSession.rangeEnd - ebSession.rangeStart)
        const doneInSpan = Math.max(0, Math.min(span, c - ebSession.rangeStart))
        const pct = Math.min(99, Math.round(((doneInSpan + ebSession.chRecv / tot) / span) * 100))
        setUiThrottled(ebSession, setUi, ebSession.turbo ? "强制极速导入正文" : "阶段 2/2 导入正文", `第 ${c + 1} 章 (${ebSession.chRecv}/${tot}片)`, pct)
      }
      if (!msg.q) {
        sendPacket({op: "eb_ack", tx, k: "ch", c, seq, ok: true})
      } else if (msg.f || seq === tot - 1) {
        sendPacket({op: "eb_ack", tx, k: "ch", c, seq, ok: true, done: false, miss: findMissingSeqs(ebSession.chParts, tot, true).join(",")})
      }
      return true
    }

    if (ebSession.missedCh) delete ebSession.missedCh[c]
    commitChapter(ebSession, c, tx, seq)
    return true
  }

  // eb_done
  const tx = String(msg.tx || "")
  const sess = ebSession
  if (!sess && tx && tx === lastDoneTx) {
    sendPacket({op: "eb_ack", tx, k: "done", seq: 0, ok: true})
    return true
  }
  if (!sess && tx) {
    tryRestoreSession(msg, ctx, "done", 0)
    return true
  }
  if (sess && (!tx || sess.tx === tx) && (sess.busy || sess.metaLoading)) {
    enqueueEbMsg(sess, msg, ctx)
    return true
  }
  if (sess && (!tx || sess.tx === tx) && !sess.tocDone && Object.keys(sess.tocMap).length > 0) {
    enqueueEbMsg(sess, msg, ctx, true)
    flushPartialToc(sess, ctx)
    return true
  }
  const title = (sess && sess.title) || String(msg.t || "电子书")
  const finalizeDone = () => {
    const syncedCnt = (sess && sess.meta && sess.meta.syncedCount) || 0
    const totCh = (sess && sess.meta && sess.meta.totalChapters) || syncedCnt
    const missMap = (sess && sess.missedCh) || {}
    if (sess && sess.chIdx >= 0 && !sess.chDoneMap[sess.chIdx] && sess.chRecv > 0) {
      missMap[sess.chIdx] = true
    }
    const missList = Object.keys(missMap)
      .map((k) => Number(k))
      .filter((n) => !isNaN(n) && !(sess && sess.chDoneMap && sess.chDoneMap[n]))
      .sort((a, b) => a - b)
    setAwake(false)
    if (tx) lastDoneTx = tx
    ebSession = null
    removeKey("eb_active_sess")
    const summary =
      missList.length > 0
        ? `「${title}」已同步 ${syncedCnt}/${totCh} 章（漏 ${missList.length} 章可重试）`
        : `「${title}」已同步 ${syncedCnt}/${totCh} 章`
    if (typeof onSummary === "function") onSummary(summary)
    setUi("success", missList.length > 0 ? "部分章节漏包" : "导入完成", summary, 100, title)
    if (tx) {
      const ack = {op: "eb_ack", tx, k: "done", seq: 0, ok: true}
      if (missList.length > 0) ack.missCh = missList.slice(0, 12).map((n) => n + 1).join(",")
      sendPacket(ack)
    }
  }
  const flushMetaAndDone = () => {
    if (sess && sess.dirtyMeta && sess.meta) {
      upsertEbookMeta(sess.meta, finalizeDone)
    } else {
      finalizeDone()
    }
  }
  if (sess && sess.meta && Object.keys(sess.tocExtra || {}).length > 0) {
    const extra = sess.tocExtra
    sess.tocExtra = {}
    mergeAndWriteBookToc(sess.id, sess.meta, extra, (ok, tocUri, tocFallback, tocCnt) => {
      if (ok) {
        sess.meta.tocReady = true
        sess.meta.tocUri = tocUri || sess.meta.tocUri
        sess.meta.tocStorageFallback = !!tocFallback
        sess.meta.tocCount = Math.max(sess.meta.tocCount || 0, tocCnt || 0)
        sess.dirtyMeta = true
      }
      flushMetaAndDone()
    })
  } else {
    flushMetaAndDone()
  }
  return true
}
