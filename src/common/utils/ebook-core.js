import file from "@system.file"
import {getRaw} from "./storage"

export const EBOOK_INDEX_KEY = "ebook_index"

export function sanitizeText(raw) {
  return String(raw || "")
    .replace(/\uFEFF/g, "")
    .replace(/\u0000/g, "")
    .replace(/\r\n/g, "\n")
    .replace(/\r/g, "\n")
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
