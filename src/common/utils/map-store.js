import fetch from "@system.fetch"
import file from "@system.file"
import {getJson, setJson} from "./storage"
import {supportsDirectFetch} from "./device"
import {buildTileUrl, getMapSourceMeta, normalizeMapSource} from "./map-core"
import {
  detectTileExt,
  MAP_META_KEY,
  MAP_PACKS_KEY,
  MAP_PINS_KEY,
  MAP_TRACKS_KEY,
  MAP_TILE_IDX_KEY,
  MAP_TILE_PREFIX,
  MAX_MAP_TILES,
  MAX_MAP_PACKS,
  MAX_MAP_PINS,
  MAX_MAP_TRACKS,
  DEFAULT_MAP_META,
  makeTileKey,
  tileExtShort,
  tileUriFor,
  loadMapMeta,
  saveMapMeta,
  loadTileIndex,
  recordTileInIndex,
  writeBinaryFile,
  saveMapTileFromBase64,
  saveMapPackMeta,
  saveMapPin,
  saveMapTrack
} from "./map-sync-store"

export {
  MAP_META_KEY,
  MAP_PACKS_KEY,
  MAP_PINS_KEY,
  MAP_TRACKS_KEY,
  MAP_TILE_IDX_KEY,
  MAP_TILE_PREFIX,
  MAX_MAP_TILES,
  MAX_MAP_PACKS,
  MAX_MAP_PINS,
  MAX_MAP_TRACKS,
  DEFAULT_MAP_META,
  makeTileKey,
  tileExtShort,
  tileUriFor,
  loadMapMeta,
  saveMapMeta,
  loadTileIndex,
  saveMapTileFromBase64,
  saveMapPackMeta,
  saveMapPin,
  saveMapTrack
}

export function syncTileIndexFromDisk(cb) {
  const done = (idx) => typeof cb === "function" && cb(idx || {})
  try {
    file.list({
      uri: "internal://files",
      success(d) {
        const list = d && Array.isArray(d.fileList) ? d.fileList : []
        const idx = {}
        for (let i = 0; i < list.length; i++) {
          const u = list[i] && list[i].uri ? String(list[i].uri) : ""
          if (u.indexOf(MAP_TILE_PREFIX) !== 0) continue
          const rest = u.slice(MAP_TILE_PREFIX.length)
          const dot = rest.lastIndexOf(".")
          if (dot <= 0) continue
          const key = rest.slice(0, dot)
          const ext = rest.slice(dot + 1).toLowerCase()
          idx[key] = ext === "png" ? "p" : "j"
        }
        setJson(MAP_TILE_IDX_KEY, idx, () => done(idx))
      },
      fail() {
        loadTileIndex(done)
      }
    })
  } catch (e) {
    loadTileIndex(done)
  }
}

/**
 * Direct watch online tile fetch using @system.fetch (responseType: "file" + "arraybuffer" fallback).
 * Automatically caches every fetched tile into internal://files/mt_* for offline reuse.
 */
export function fetchTileViaSystemFetch(src, z, x, y, cb) {
  const done = (ok, uri, err) => typeof cb === "function" && cb(!!ok, uri || "", err || "")
  if (!fetch || typeof fetch.fetch !== "function" || !supportsDirectFetch()) {
    return done(false, "", "unsupported")
  }
  const sId = normalizeMapSource(src)
  const url = buildTileUrl(sId, z, x, y)
  const key = makeTileKey(sId, z, x, y)
  const meta = getMapSourceMeta(sId)
  const headers = {"User-Agent": "Mozilla/5.0 (Linux; Android 14) SparkBox/1.0"}

  const copyTempToCache = (tempUri, ext, allowMkdir) => {
    const dstUri = tileUriFor(sId, z, x, y, ext)
    try {
      file.copy({
        srcUri: tempUri,
        dstUri,
        success() {
          try {
            file.delete({uri: tempUri})
          } catch (e) {}
          recordTileInIndex(key, tileExtShort(ext), () => done(true, dstUri))
        },
        fail() {
          if (allowMkdir && typeof file.mkdir === "function") {
            try {
              file.mkdir({
                uri: "internal://files",
                recursive: true,
                complete() {
                  copyTempToCache(tempUri, ext, false)
                }
              })
              return
            } catch (e) {}
          }
          // Even if copy fails, tempUri itself is directly renderable by <image>
          done(true, tempUri)
        }
      })
    } catch (e) {
      done(true, tempUri)
    }
  }

  const tryArrayBuffer = () => {
    try {
      fetch.fetch({
        url,
        method: "GET",
        header: headers,
        responseType: "arraybuffer",
        success(res) {
          if (!res || Number(res.code) < 200 || Number(res.code) >= 300 || !res.data) {
            return done(false, "", `http_${res ? res.code : 0}`)
          }
          const u8 = res.data instanceof Uint8Array ? res.data : new Uint8Array(res.data)
          if (!u8 || u8.length < 32) return done(false, "", "empty")
          const ext = detectTileExt(u8, meta.ext)
          const dstUri = tileUriFor(sId, z, x, y, ext)
          writeBinaryFile(dstUri, u8, (ok, err) => {
            if (!ok) return done(false, "", err)
            recordTileInIndex(key, tileExtShort(ext), () => done(true, dstUri))
          })
        },
        fail(data, code) {
          done(false, "", `${code || data || "net"}`)
        }
      })
    } catch (e) {
      done(false, "", "exc")
    }
  }

  try {
    fetch.fetch({
      url,
      method: "GET",
      header: headers,
      responseType: "file",
      success(res) {
        if (!res || Number(res.code) < 200 || Number(res.code) >= 300) {
          return done(false, "", `http_${res ? res.code : 0}`)
        }
        if (typeof res.data === "string" && res.data.length > 4) {
          const ct = res.headers && (res.headers["Content-Type"] || res.headers["content-type"]) ? String(res.headers["Content-Type"] || res.headers["content-type"]) : ""
          const ext = ct.indexOf("jpeg") >= 0 || ct.indexOf("jpg") >= 0 ? "jpg" : ct.indexOf("png") >= 0 ? "png" : meta.ext
          copyTempToCache(res.data, ext, true)
          return
        }
        tryArrayBuffer()
      },
      fail(data, code) {
        if (Number(code) === 202) {
          tryArrayBuffer()
          return
        }
        done(false, "", `${code || data || "net"}`)
      }
    })
  } catch (e) {
    tryArrayBuffer()
  }
}

export function loadMapPacks(cb) {
  getJson(MAP_PACKS_KEY, [], (arr) => {
    const list = Array.isArray(arr) ? arr.filter((x) => x && x.id && x.name) : []
    if (typeof cb === "function") cb(list)
  })
}

export function deleteMapPack(id, cb) {
  loadMapPacks((cur) => {
    const next = cur.filter((x) => x && x.id !== id)
    setJson(MAP_PACKS_KEY, next, (ok) => typeof cb === "function" && cb(!!ok, next))
  })
}

export function loadMapPins(cb) {
  getJson(MAP_PINS_KEY, [], (arr) => {
    const list = Array.isArray(arr) ? arr.filter((x) => x && x.id) : []
    if (typeof cb === "function") cb(list)
  })
}

export function deleteMapPin(id, cb) {
  loadMapPins((cur) => {
    const next = cur.filter((x) => x && x.id !== id)
    setJson(MAP_PINS_KEY, next, (ok) => typeof cb === "function" && cb(!!ok, next))
  })
}

export function loadMapTracks(cb) {
  getJson(MAP_TRACKS_KEY, [], (arr) => {
    const list = Array.isArray(arr) ? arr.filter((x) => x && x.id && Array.isArray(x.pts) && x.pts.length >= 2) : []
    if (typeof cb === "function") cb(list)
  })
}

export function deleteMapTrack(id, cb) {
  loadMapTracks((cur) => {
    const next = cur.filter((x) => x && x.id !== id)
    setJson(MAP_TRACKS_KEY, next, (ok) => typeof cb === "function" && cb(!!ok, next))
  })
}
