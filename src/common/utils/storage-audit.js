import storage from "@system.storage"
import file from "@system.file"
import {removeKey} from "./storage"

const PREFIX = "sb_v1_"

export const KNOWN_STORAGE_KEYS = [
  "settings",
  "notes",
  "mood_records",
  "daily_activity",
  "breathe_stats",
  "reader_docs",
  "ebook_index",
  "ebook_prefs",
  "habits",
  "targets",
  "timetable",
  "counters",
  "pomo_stats",
  "water_log",
  "saved_codes",
  "totp_accounts",
  "live_feed",
  "live_weather",
  "live_news",
  "live_stocks",
  "live_feed_meta",
  "sync_link_meta",
  "sync_live_meta",
  "eb_active_sess",
  "fav_quotes",
  "vocab_mastered",
  "vocab_prog",
  "vocab_cfg",
  "vocab_favs",
  "vocab_hist",
  "vocab_manual",
  "cube_times",
  "cps_best",
  "muyu_merit",
  "pixel_art",
  "g2048_best",
  "passbox",
  "todos",
  "fx_rates",
  "custom_flashcards",
  "marquee_custom",
  "recent_tools",
  "ebook_bookmarks",
  "game_records",
  "caffeine_log",
  "caffeine_prefs",
  "ai_config",
  "ai_skills",
  "ai_sessions",
  "ai_stats",
  "ai_memory",
  "ai_audit_log",
  "album_index",
  "map_meta",
  "map_packs",
  "map_pins",
  "map_tracks",
  "map_tile_idx",
  "map_nav",
  "map_hist",
  "tool_search_hist"
]

export const CACHE_STORAGE_KEYS = [
  "live_feed",
  "live_weather",
  "live_news",
  "live_stocks",
  "live_feed_meta",
  "sync_link_meta",
  "sync_live_meta",
  "pending_eb_init",
  "pending_ic_msg",
  "tool_search_hist"
]

export const DOC_STORAGE_KEYS = ["ebook_index", "reader_docs", "ebook_bookmarks", "eb_active_sess"]
export const ALBUM_STORAGE_KEYS = ["album_index"]
export const MAP_STORAGE_KEYS = ["map_meta", "map_packs", "map_pins", "map_tracks", "map_tile_idx", "map_nav", "map_hist"]

export const AI_STORAGE_KEYS = ["ai_config", "ai_skills", "ai_sessions", "ai_memory", "ai_stats", "ai_audit_log"]
export const AI_HISTORY_KEYS = ["ai_sessions", "ai_stats", "ai_audit_log"]

function utf8ByteLen(str) {
  const s = String(str || "")
  let bytes = 0
  for (let i = 0; i < s.length; i++) {
    const c = s.charCodeAt(i)
    if (c < 0x80) bytes += 1
    else if (c < 0x800) bytes += 2
    else if (c >= 0xd800 && c <= 0xdbff) {
      bytes += 4
      i++
    } else bytes += 3
  }
  return bytes
}

export function listDirFiles(uri, cb) {
  try {
    file.list({
      uri,
      success(data) {
        const list = data && Array.isArray(data.fileList) ? data.fileList : []
        if (typeof cb === "function") cb(list)
      },
      fail() {
        if (typeof cb === "function") cb([])
      }
    })
  } catch (e) {
    if (typeof cb === "function") cb([])
  }
}

export function deleteFileUris(uris, cb) {
  const list = Array.isArray(uris) ? uris.filter(Boolean) : []
  if (list.length === 0) {
    if (typeof cb === "function") cb(true)
    return
  }
  let left = list.length
  const doneOne = () => {
    left--
    if (left <= 0 && typeof cb === "function") cb(true)
  }
  for (let i = 0; i < list.length; i++) {
    try {
      file.delete({uri: list[i], success: doneOne, fail: doneOne})
    } catch (e) {
      doneOne()
    }
  }
}

export function scanStorageBreakdown(cb) {
  const stats = {
    totalBytes: 0,
    clearableBytes: 0,
    cacheBytes: 0,
    docBytes: 0,
    albumBytes: 0,
    albumCount: 0,
    mapBytes: 0,
    mapTileCount: 0,
    aiBytes: 0,
    aiSessionBytes: 0,
    aiSkillBytes: 0,
    aiMemoryBytes: 0,
    aiConfigBytes: 0,
    coreBytes: 0,
    keyCount: 0,
    fileCount: 0,
    cacheFiles: [],
    docFiles: [],
    albumFiles: [],
    mapFiles: [],
    ebookFallbackKeys: []
  }

  const scanKeys = KNOWN_STORAGE_KEYS.indexOf("ai_audit_log") >= 0 ? KNOWN_STORAGE_KEYS : KNOWN_STORAGE_KEYS.concat(["ai_audit_log"])
  let kvPending = scanKeys.length
  const extraKeys = []

  const scanFilesAndFinish = () => {
    let dirPending = 2
    const doneDir = () => {
      dirPending--
      if (dirPending <= 0) {
        stats.totalBytes = stats.cacheBytes + stats.docBytes + stats.albumBytes + stats.mapBytes + stats.aiBytes + stats.coreBytes
        stats.clearableBytes = stats.cacheBytes + stats.docBytes + stats.albumBytes + stats.mapBytes + stats.aiSessionBytes
        if (typeof cb === "function") cb(stats)
      }
    }
    listDirFiles("internal://files", (files) => {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        if (!f || !f.uri) continue
        const len = Math.max(0, Number(f.length) || 0)
        stats.fileCount++
        const uriStr = String(f.uri)
        if (uriStr.indexOf("/al_") >= 0) {
          stats.albumBytes += len
          stats.albumCount++
          stats.albumFiles.push(f.uri)
        } else if (uriStr.indexOf("/mt_") >= 0) {
          stats.mapBytes += len
          stats.mapTileCount++
          stats.mapFiles.push(f.uri)
        } else {
          stats.docBytes += len
          stats.docFiles.push(f.uri)
        }
      }
      doneDir()
    })
    listDirFiles("internal://cache", (files) => {
      for (let i = 0; i < files.length; i++) {
        const f = files[i]
        if (!f || !f.uri) continue
        const len = Math.max(0, Number(f.length) || 0)
        stats.fileCount++
        stats.cacheBytes += len
        stats.cacheFiles.push(f.uri)
      }
      doneDir()
    })
  }

  const scanFallbackKeys = () => {
    if (extraKeys.length === 0) {
      scanFilesAndFinish()
      return
    }
    let left = extraKeys.length
    const doneExtra = () => {
      left--
      if (left <= 0) scanFilesAndFinish()
    }
    for (let i = 0; i < extraKeys.length; i++) {
      const ek = extraKeys[i]
      const fullKey = PREFIX + ek
      try {
        storage.get({
          key: fullKey,
          default: "",
          success(data) {
            if (data !== "" && data !== undefined && data !== null) {
              stats.keyCount++
              stats.docBytes += utf8ByteLen(fullKey) + utf8ByteLen(String(data))
              stats.ebookFallbackKeys.push(ek)
            }
            doneExtra()
          },
          fail: doneExtra
        })
      } catch (e) {
        doneExtra()
      }
    }
  }

  const doneKv = () => {
    kvPending--
    if (kvPending <= 0) scanFallbackKeys()
  }

  for (let i = 0; i < scanKeys.length; i++) {
    const k = scanKeys[i]
    const fullKey = PREFIX + k
    try {
      storage.get({
        key: fullKey,
        default: "",
        success(data) {
          if (data !== "" && data !== undefined && data !== null) {
            const str = String(data)
            const sz = utf8ByteLen(fullKey) + utf8ByteLen(str)
            stats.keyCount++
            if (CACHE_STORAGE_KEYS.indexOf(k) >= 0) {
              stats.cacheBytes += sz
            } else if (DOC_STORAGE_KEYS.indexOf(k) >= 0) {
              stats.docBytes += sz
            } else if (ALBUM_STORAGE_KEYS.indexOf(k) >= 0) {
              stats.albumBytes += sz
            } else if (MAP_STORAGE_KEYS.indexOf(k) >= 0) {
              stats.mapBytes += sz
            } else if (AI_STORAGE_KEYS.indexOf(k) >= 0) {
              stats.aiBytes += sz
              if (k === "ai_sessions" || k === "ai_audit_log") stats.aiSessionBytes += sz
              else if (k === "ai_skills") stats.aiSkillBytes += sz
              else if (k === "ai_memory") stats.aiMemoryBytes += sz
              else stats.aiConfigBytes += sz
            } else {
              stats.coreBytes += sz
            }
            if (k === "ebook_index") {
              try {
                const idxArr = JSON.parse(str)
                if (Array.isArray(idxArr)) {
                  for (let j = 0; j < idxArr.length; j++) {
                    const bk = idxArr[j]
                    if (!bk || !bk.id) continue
                    extraKeys.push("ebook_body_" + bk.id)
                    extraKeys.push("ebook_toc_" + bk.id)
                    if (Array.isArray(bk.chapters)) {
                      for (let c = 0; c < bk.chapters.length; c++) {
                        if (bk.chapters[c] && bk.chapters[c].storageFallback) {
                          extraKeys.push("ebook_ch_" + bk.id + "_" + c)
                        }
                      }
                    }
                    if (Array.isArray(bk.syncedRanges) && bk.tocStorageFallback) {
                      for (let r = 0; r < bk.syncedRanges.length; r++) {
                        const seg = bk.syncedRanges[r]
                        if (Array.isArray(seg) && seg.length >= 2) {
                          const lo = Math.max(0, Number(seg[0]) || 0)
                          const hi = Math.max(lo, Number(seg[1]) || 0)
                          for (let c = lo; c <= hi; c++) {
                            extraKeys.push("ebook_ch_" + bk.id + "_" + c)
                          }
                        }
                      }
                    }
                  }
                }
              } catch (e) {
                // ignore malformed json
              }
            }
          }
          doneKv()
        },
        fail: doneKv
      })
    } catch (e) {
      doneKv()
    }
  }
}

export function clearCacheOnly(cb) {
  let pending = CACHE_STORAGE_KEYS.length + 1
  const doneOne = () => {
    pending--
    if (pending <= 0 && typeof cb === "function") cb(true)
  }
  for (let i = 0; i < CACHE_STORAGE_KEYS.length; i++) {
    removeKey(CACHE_STORAGE_KEYS[i], doneOne)
  }
  listDirFiles("internal://cache", (files) => {
    deleteFileUris(files.map((f) => f && f.uri), doneOne)
  })
}

export function clearDocsAndEbooks(cb) {
  scanStorageBreakdown((st) => {
    const keysToRemove = DOC_STORAGE_KEYS.concat(st.ebookFallbackKeys || [])
    let pending = keysToRemove.length + 1
    const doneOne = () => {
      pending--
      if (pending <= 0 && typeof cb === "function") cb(true)
    }
    for (let i = 0; i < keysToRemove.length; i++) {
      removeKey(keysToRemove[i], doneOne)
    }
    deleteFileUris(st.docFiles || [], doneOne)
  })
}

export function clearAlbumOnly(cb) {
  scanStorageBreakdown((st) => {
    let pending = ALBUM_STORAGE_KEYS.length + 1
    const doneOne = () => {
      pending--
      if (pending <= 0 && typeof cb === "function") cb(true)
    }
    for (let i = 0; i < ALBUM_STORAGE_KEYS.length; i++) {
      removeKey(ALBUM_STORAGE_KEYS[i], doneOne)
    }
    deleteFileUris(st.albumFiles || [], doneOne)
  })
}

export function clearMapOnly(cb) {
  scanStorageBreakdown((st) => {
    let pending = MAP_STORAGE_KEYS.length + 1
    const doneOne = () => {
      pending--
      if (pending <= 0 && typeof cb === "function") cb(true)
    }
    for (let i = 0; i < MAP_STORAGE_KEYS.length; i++) {
      removeKey(MAP_STORAGE_KEYS[i], doneOne)
    }
    deleteFileUris(st.mapFiles || [], doneOne)
  })
}

export function clearAiHistoryOnly(cb) {
  let pending = AI_HISTORY_KEYS.length
  const doneOne = () => {
    pending--
    if (pending <= 0 && typeof cb === "function") cb(true)
  }
  for (let i = 0; i < AI_HISTORY_KEYS.length; i++) {
    removeKey(AI_HISTORY_KEYS[i], doneOne)
  }
}

export function clearAllDataAndFiles(clearStorageFn, cb) {
  let pending = 3
  const doneOne = () => {
    pending--
    if (pending <= 0 && typeof cb === "function") cb(true)
  }
  clearStorageFn(doneOne)
  listDirFiles("internal://files", (files) => {
    deleteFileUris(files.map((f) => f && f.uri), doneOne)
  })
  listDirFiles("internal://cache", (files) => {
    deleteFileUris(files.map((f) => f && f.uri), doneOne)
  })
}
