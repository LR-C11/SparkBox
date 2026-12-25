import file from "@system.file"
import {getJson, setJson} from "./storage"

export const MAP_META_KEY = "map_meta"
export const MAP_PACKS_KEY = "map_packs"
export const MAP_PINS_KEY = "map_pins"
export const MAP_TRACKS_KEY = "map_tracks"
export const MAP_TILE_IDX_KEY = "map_tile_idx"
export const MAP_TILE_PREFIX = "internal://files/mt_"
export const MAX_MAP_TILES = 160
export const MAX_MAP_PACKS = 16
export const MAX_MAP_PINS = 24
export const MAX_MAP_TRACKS = 8

export const DEFAULT_MAP_META = {
  lat: 39.9087,
  lon: 116.3975,
  z: 14,
  src: "amap",
  onlineMode: true,
  followGps: false,
  activeTrackId: ""
}

const B64_S = "ABCDEFGHIJKLMNOPQRSTUVWXYZabcdefghijklmnopqrstuvwxyz0123456789+/"

export function detectTileExt(u8, fb) {
  if (u8 && u8.length >= 4) {
    if (u8[0] === 0xff && u8[1] === 0xd8) return "jpg"
    if (u8[0] === 0x89 && u8[1] === 0x50 && u8[2] === 0x4e && u8[3] === 0x47) return "png"
  }
  return String(fb || "").toLowerCase().indexOf("p") === 0 ? "png" : "jpg"
}

function decodeB64(b64) {
  const s = String(b64 || "")
  let n = s.length
  while (n > 0 && (s.charCodeAt(n - 1) === 61 || s.charCodeAt(n - 1) <= 32)) n--
  const out = new Uint8Array(Math.floor((n * 3) / 4))
  let buf = 0
  let bits = 0
  let pos = 0
  for (let i = 0; i < n; i++) {
    const v = B64_S.indexOf(s.charAt(i))
    if (v < 0) continue
    buf = (buf << 6) | v
    bits += 6
    if (bits >= 8) {
      bits -= 8
      if (pos < out.length) out[pos++] = (buf >> bits) & 0xff
    }
  }
  return pos === out.length ? out : out.subarray(0, pos)
}

export function normMapSrc(src) {
  const s = String(src || "").toLowerCase()
  if (s === "amap_sat" || s === "sat") return "amap_sat"
  if (s === "osm") return "osm"
  return "amap"
}

export function makeTileKey(src, z, x, y) {
  return `${normMapSrc(src)}_${z}_${x}_${y}`
}

export function tileExtShort(ext) {
  return String(ext || "").toLowerCase().indexOf("p") === 0 ? "p" : "j"
}

export function tileUriFor(src, z, x, y, extOrShort) {
  const e = tileExtShort(extOrShort) === "p" ? "png" : "jpg"
  return `${MAP_TILE_PREFIX}${makeTileKey(src, z, x, y)}.${e}`
}

export function loadMapMeta(cb) {
  getJson(MAP_META_KEY, null, (m) => {
    const out = Object.assign({}, DEFAULT_MAP_META, m && typeof m === "object" ? m : {})
    out.src = normMapSrc(out.src)
    out.z = Math.max(10, Math.min(17, Math.round(Number(out.z) || 14)))
    if (typeof cb === "function") cb(out)
  })
}

export function saveMapMeta(meta, cb) {
  const clean = Object.assign({}, DEFAULT_MAP_META, meta || {})
  clean.src = normMapSrc(clean.src)
  clean.z = Math.max(10, Math.min(17, Math.round(Number(clean.z) || 14)))
  setJson(MAP_META_KEY, clean, (ok) => typeof cb === "function" && cb(!!ok))
}

export function loadTileIndex(cb) {
  getJson(MAP_TILE_IDX_KEY, null, (idx) => {
    const map = idx && typeof idx === "object" && !Array.isArray(idx) ? idx : {}
    if (typeof cb === "function") cb(map)
  })
}

export function recordTileInIndex(key, extShort, cb) {
  loadTileIndex((idx) => {
    const next = Object.assign({}, idx)
    if (next[key]) delete next[key]
    next[key] = extShort
    const keys = Object.keys(next)
    while (keys.length > MAX_MAP_TILES) {
      const oldest = keys.shift()
      const oldExt = next[oldest] === "p" ? "png" : "jpg"
      delete next[oldest]
      try {
        file.delete({uri: `${MAP_TILE_PREFIX}${oldest}.${oldExt}`})
      } catch (e) {}
    }
    setJson(MAP_TILE_IDX_KEY, next, () => typeof cb === "function" && cb(next))
  })
}

export function writeBinaryFile(uri, u8, cb) {
  const done = (ok, err) => typeof cb === "function" && cb(!!ok, err || "")
  const attempt = (payload, allowMkdir, allowAb) => {
    try {
      file.writeArrayBuffer({
        uri,
        buffer: payload,
        position: 0,
        append: false,
        success() {
          done(true)
        },
        fail(data, code) {
          if (allowMkdir && typeof file.mkdir === "function") {
            try {
              file.mkdir({
                uri: "internal://files",
                recursive: true,
                complete() {
                  attempt(payload, false, allowAb)
                }
              })
              return
            } catch (e) {}
          }
          if (allowAb && payload && payload.buffer && payload instanceof Uint8Array) {
            attempt(payload.buffer, false, false)
            return
          }
          done(false, `${code || data || "io"}`)
        }
      })
    } catch (e) {
      if (allowAb && payload && payload.buffer && payload instanceof Uint8Array) {
        attempt(payload.buffer, allowMkdir, false)
        return
      }
      done(false, "exc")
    }
  }
  attempt(u8, true, true)
}

export function saveMapTileFromBase64(opts, cb) {
  const done = (ok, msg, uri) => typeof cb === "function" && cb(!!ok, msg || "", uri || "")
  const o = opts && typeof opts === "object" ? opts : {}
  const src = normMapSrc(o.src)
  const z = Math.round(Number(o.z) || 0)
  const x = Math.round(Number(o.x) || 0)
  const y = Math.round(Number(o.y) || 0)
  if (z < 1 || z > 19 || x < 0 || y < 0) return done(false, "瓦片坐标无效")
  const u8 = decodeB64(o.b64 || "")
  if (!u8 || u8.length < 32) return done(false, "瓦片数据为空或损坏")
  const ext = detectTileExt(u8, o.ext || "jpg")
  const key = makeTileKey(src, z, x, y)
  const uri = tileUriFor(src, z, x, y, ext)
  writeBinaryFile(uri, u8, (ok, err) => {
    if (!ok) return done(false, `瓦片写入失败(${err})`)
    recordTileInIndex(key, tileExtShort(ext), () => {
      done(true, `已缓存瓦片 Z${z} (${(u8.length / 1024).toFixed(1)}KB)`, uri)
    })
  })
}

export function saveMapPackMeta(pack, cb) {
  const done = (ok, msg) => typeof cb === "function" && cb(!!ok, msg || "")
  const p = pack && typeof pack === "object" ? pack : null
  if (!p) return done(false, "区域包数据无效")
  const now = Date.now()
  const item = {
    id: String(p.id || "mp_" + now).slice(0, 32),
    name: String(p.name || "离线区域").trim().slice(0, 20) || "离线区域",
    lat: Number(p.lat) || 39.9087,
    lon: Number(p.lon) || 116.3975,
    z: Math.max(10, Math.min(17, Math.round(Number(p.z) || 14))),
    src: normMapSrc(p.src),
    grid: Math.max(1, Math.min(7, Math.round(Number(p.grid) || 3))),
    tiles: Math.max(1, Math.round(Number(p.tiles) || 9)),
    ts: now
  }
  getJson(MAP_PACKS_KEY, [], (cur) => {
    const arr = Array.isArray(cur) ? cur.filter((x) => x && x.id && x.id !== item.id && x.name !== item.name) : []
    arr.unshift(item)
    setJson(MAP_PACKS_KEY, arr.slice(0, MAX_MAP_PACKS), (ok) => {
      if (!ok) return done(false, "区域索引写入失败")
      loadMapMeta((meta) => {
        meta.lat = item.lat
        meta.lon = item.lon
        meta.z = item.z
        meta.src = item.src
        saveMapMeta(meta, () => done(true, `已保存离线区域「${item.name}」`))
      })
    })
  })
}

export function saveMapPin(pin, cb) {
  const done = (ok, msg, list) => typeof cb === "function" && cb(!!ok, msg || "", list || [])
  const p = pin && typeof pin === "object" ? pin : null
  if (!p || isNaN(Number(p.lat)) || isNaN(Number(p.lon))) return done(false, "标点坐标无效")
  const now = Date.now()
  const item = {
    id: String(p.id || "pin_" + now).slice(0, 32),
    name: String(p.name || "收藏标点").trim().slice(0, 20) || "收藏标点",
    lat: Number(Number(p.lat).toFixed(6)),
    lon: Number(Number(p.lon).toFixed(6)),
    note: String(p.note || "").trim().slice(0, 32),
    ts: now
  }
  getJson(MAP_PINS_KEY, [], (cur) => {
    const base = Array.isArray(cur) ? cur.filter((x) => x && x.id && x.id !== item.id) : []
    const next = [item].concat(base).slice(0, MAX_MAP_PINS)
    setJson(MAP_PINS_KEY, next, (ok) => done(ok, ok ? `已收藏标点「${item.name}」` : "标点写入失败", next))
  })
}

export function saveMapTrack(track, cb) {
  const done = (ok, msg) => typeof cb === "function" && cb(!!ok, msg || "")
  const t = track && typeof track === "object" ? track : null
  const rawPts = t && Array.isArray(t.pts) ? t.pts : []
  const pts = []
  for (let i = 0; i < rawPts.length && pts.length < 180; i++) {
    const pt = rawPts[i]
    if (Array.isArray(pt) && pt.length >= 2) {
      const la = Number(pt[0])
      const lo = Number(pt[1])
      if (!isNaN(la) && !isNaN(lo)) pts.push([Number(la.toFixed(5)), Number(lo.toFixed(5))])
    }
  }
  if (pts.length < 2) return done(false, "GPX 轨迹点数不足")
  const now = Date.now()
  const item = {
    id: String(t.id || "trk_" + now).slice(0, 32),
    name: String(t.name || "GPX 轨迹").trim().slice(0, 22) || "GPX 轨迹",
    distM: Math.max(0, Math.round(Number(t.distM) || 0)),
    pts,
    ts: now
  }
  getJson(MAP_TRACKS_KEY, [], (cur) => {
    const base = Array.isArray(cur) ? cur.filter((x) => x && x.id && x.id !== item.id && x.name !== item.name) : []
    const next = [item].concat(base).slice(0, MAX_MAP_TRACKS)
    setJson(MAP_TRACKS_KEY, next, (ok) => {
      if (!ok) return done(false, "轨迹保存失败")
      loadMapMeta((meta) => {
        meta.activeTrackId = item.id
        meta.lat = pts[0][0]
        meta.lon = pts[0][1]
        saveMapMeta(meta, () => done(true, `已导入轨迹「${item.name}」(${pts.length}点)`))
      })
    })
  })
}
