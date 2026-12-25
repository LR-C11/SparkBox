/**
 * SparkBox Map Core Math — Zero-Dependency Web Mercator, WGS-84 <-> GCJ-02,
 * Haversine Distance, Scale Bar, Zero-Key Mainland China Tile URLs & GPX Projection
 */

const PI = Math.PI
const EARTH_R = 6378137.0
const EE = 0.00669342162296594323

export const MAP_MIN_ZOOM = 10
export const MAP_MAX_ZOOM = 17
export const TILE_SIZE = 256

export const MAP_SOURCES = [
  {id: "amap", label: "高德标准", short: "高德", gcj: true, ext: "png"},
  {id: "amap_sat", label: "高德卫星", short: "卫星", gcj: true, ext: "jpg"},
  {id: "osm", label: "OSM 国际", short: "OSM", gcj: false, ext: "png"}
]

export function normalizeMapSource(src) {
  const s = String(src || "amap").toLowerCase()
  if (s === "amap_sat" || s === "sat") return "amap_sat"
  if (s === "osm") return "osm"
  return "amap"
}

export function getMapSourceMeta(src) {
  const id = normalizeMapSource(src)
  for (let i = 0; i < MAP_SOURCES.length; i++) {
    if (MAP_SOURCES[i].id === id) return MAP_SOURCES[i]
  }
  return MAP_SOURCES[0]
}

export function srcUsesGcj02(src) {
  return getMapSourceMeta(src).gcj
}

export function buildTileUrl(src, z, x, y) {
  const id = normalizeMapSource(src)
  const sub = ((Math.abs(x + y) % 4) + 1)
  if (id === "amap_sat") {
    return `https://wprd0${sub}.is.autonavi.com/appmaptile?x=${x}&y=${y}&z=${z}&lang=zh_cn&size=1&scl=1&style=6`
  }
  if (id === "osm") {
    return `https://tile.openstreetmap.org/${z}/${x}/${y}.png`
  }
  return `https://webrd0${sub}.is.autonavi.com/appmaptile?lang=zh_cn&size=1&scale=1&style=8&x=${x}&y=${y}&z=${z}`
}

export function outOfChina(lat, lon) {
  return lon < 72.004 || lon > 137.8347 || lat < 0.8293 || lat > 55.8271
}

function transformLat(x, y) {
  let ret = -100.0 + 2.0 * x + 3.0 * y + 0.2 * y * y + 0.1 * x * y + 0.2 * Math.sqrt(Math.abs(x))
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0
  ret += ((20.0 * Math.sin(y * PI) + 40.0 * Math.sin((y / 3.0) * PI)) * 2.0) / 3.0
  ret += ((160.0 * Math.sin((y / 12.0) * PI) + 320.0 * Math.sin((y * PI) / 30.0)) * 2.0) / 3.0
  return ret
}

function transformLon(x, y) {
  let ret = 300.0 + x + 2.0 * y + 0.1 * x * x + 0.1 * x * y + 0.1 * Math.sqrt(Math.abs(x))
  ret += ((20.0 * Math.sin(6.0 * x * PI) + 20.0 * Math.sin(2.0 * x * PI)) * 2.0) / 3.0
  ret += ((20.0 * Math.sin(x * PI) + 40.0 * Math.sin((x / 3.0) * PI)) * 2.0) / 3.0
  ret += ((150.0 * Math.sin((x / 12.0) * PI) + 300.0 * Math.sin((x / 30.0) * PI)) * 2.0) / 3.0
  return ret
}

export function wgs84ToGcj02(lat, lon) {
  const la = Number(lat) || 0
  const lo = Number(lon) || 0
  if (outOfChina(la, lo)) return {lat: la, lon: lo}
  let dLat = transformLat(lo - 105.0, la - 35.0)
  let dLon = transformLon(lo - 105.0, la - 35.0)
  const radLat = (la / 180.0) * PI
  let magic = Math.sin(radLat)
  magic = 1 - EE * magic * magic
  const sqrtMagic = Math.sqrt(magic)
  dLat = (dLat * 180.0) / (((EARTH_R * (1 - EE)) / (magic * sqrtMagic)) * PI)
  dLon = (dLon * 180.0) / ((EARTH_R / sqrtMagic) * Math.cos(radLat) * PI)
  return {lat: la + dLat, lon: lo + dLon}
}

export function gcj02ToWgs84(lat, lon) {
  const la = Number(lat) || 0
  const lo = Number(lon) || 0
  if (outOfChina(la, lo)) return {lat: la, lon: lo}
  const g = wgs84ToGcj02(la, lo)
  return {lat: la * 2 - g.lat, lon: lo * 2 - g.lon}
}

export function clampLat(lat) {
  return Math.max(-85.0511, Math.min(85.0511, Number(lat) || 0))
}

export function wrapLon(lon) {
  let v = Number(lon) || 0
  while (v < -180) v += 360
  while (v > 180) v -= 360
  return v
}

export function latLonToWorldPx(lat, lon, z) {
  const la = clampLat(lat)
  const lo = wrapLon(lon)
  const scale = TILE_SIZE * Math.pow(2, z)
  const x = ((lo + 180) / 360) * scale
  const sinLat = Math.sin((la * PI) / 180)
  const y = (0.5 - Math.log((1 + sinLat) / (1 - sinLat)) / (4 * PI)) * scale
  return {x, y}
}

export function worldPxToLatLon(wx, wy, z) {
  const scale = TILE_SIZE * Math.pow(2, z)
  const lon = wrapLon((wx / scale) * 360 - 180)
  const n = PI - (2 * PI * wy) / scale
  const lat = clampLat((180 / PI) * Math.atan(0.5 * (Math.exp(n) - Math.exp(-n))))
  return {lat, lon}
}

export function latLonToTile(lat, lon, z) {
  const p = latLonToWorldPx(lat, lon, z)
  const maxT = Math.pow(2, z)
  const tx = Math.max(0, Math.min(maxT - 1, Math.floor(p.x / TILE_SIZE)))
  const ty = Math.max(0, Math.min(maxT - 1, Math.floor(p.y / TILE_SIZE)))
  return {
    tx,
    ty,
    fx: p.x - tx * TILE_SIZE,
    fy: p.y - ty * TILE_SIZE,
    wx: p.x,
    wy: p.y
  }
}

export function toDisplayCoord(wgsLat, wgsLon, src) {
  return srcUsesGcj02(src) ? wgs84ToGcj02(wgsLat, wgsLon) : {lat: Number(wgsLat) || 0, lon: Number(wgsLon) || 0}
}

export function haversineMeters(lat1, lon1, lat2, lon2) {
  const r1 = (lat1 * PI) / 180
  const r2 = (lat2 * PI) / 180
  const dLat = ((lat2 - lat1) * PI) / 180
  const dLon = ((lon2 - lon1) * PI) / 180
  const a = Math.sin(dLat / 2) * Math.sin(dLat / 2) + Math.cos(r1) * Math.cos(r2) * Math.sin(dLon / 2) * Math.sin(dLon / 2)
  return 2 * EARTH_R * Math.atan2(Math.sqrt(a), Math.sqrt(Math.max(0, 1 - a)))
}

export function formatDistMeters(meters) {
  const m = Math.max(0, Number(meters) || 0)
  if (m < 1000) return `${Math.round(m)}m`
  if (m < 10000) return `${(m / 1000).toFixed(2)}km`
  return `${(m / 1000).toFixed(1)}km`
}

export function metersPerPixel(lat, z) {
  return (156543.03392 * Math.cos((clampLat(lat) * PI) / 180)) / Math.pow(2, z)
}

export function formatScaleBar(lat, z, barPx) {
  const px = Math.max(24, Number(barPx) || 64)
  const rawM = metersPerPixel(lat, z) * px
  const steps = [10, 20, 50, 100, 200, 500, 1000, 2000, 5000, 10000, 20000, 50000]
  let best = steps[0]
  for (let i = 0; i < steps.length; i++) {
    if (steps[i] <= rawM * 1.25) best = steps[i]
  }
  const actualPx = Math.max(22, Math.min(96, Math.round(best / Math.max(0.01, metersPerPixel(lat, z)))))
  return {label: formatDistMeters(best), widthPx: actualPx}
}

export function headingLabel(deg) {
  const d = ((Number(deg) || 0) % 360 + 360) % 360
  const dirs = ["北", "东北", "东", "东南", "南", "西南", "西", "西北"]
  return dirs[Math.round(d / 45) % 8]
}

/**
 * Project a WGS-84 point onto screen coordinates relative to a WGS-84 map center.
 */
export function projectPointToScreen(ptLat, ptLon, centerLat, centerLon, z, viewW, viewH, src) {
  const cDisp = toDisplayCoord(centerLat, centerLon, src)
  const pDisp = toDisplayCoord(ptLat, ptLon, src)
  const cw = latLonToWorldPx(cDisp.lat, cDisp.lon, z)
  const pw = latLonToWorldPx(pDisp.lat, pDisp.lon, z)
  return {
    x: Math.round(viewW / 2 + (pw.x - cw.x)),
    y: Math.round(viewH / 2 + (pw.y - cw.y))
  }
}

/**
 * Sample visible GPX route beads on screen for 60Hz LVGL rendering without canvas RAM.
 */
export function sampleTrackBeads(pts, centerLat, centerLon, z, viewW, viewH, src, maxBeads) {
  const limit = Math.max(12, Math.min(72, Number(maxBeads) || 56))
  if (!Array.isArray(pts) || pts.length < 2) {
    return {beads: [], startPt: null, endPt: null}
  }
  const cDisp = toDisplayCoord(centerLat, centerLon, src)
  const cw = latLonToWorldPx(cDisp.lat, cDisp.lon, z)
  const halfW = viewW / 2
  const halfH = viewH / 2
  const pad = 12
  const proj = []
  for (let i = 0; i < pts.length; i++) {
    const item = pts[i]
    if (!Array.isArray(item) || item.length < 2) continue
    const pd = toDisplayCoord(item[0], item[1], src)
    const pw = latLonToWorldPx(pd.lat, pd.lon, z)
    proj.push({x: halfW + (pw.x - cw.x), y: halfH + (pw.y - cw.y)})
  }
  if (proj.length < 2) return {beads: [], startPt: null, endPt: null}

  const beads = []
  const stepPx = 11
  let lastX = -9999
  let lastY = -9999
  for (let i = 0; i < proj.length - 1 && beads.length < limit; i++) {
    const a = proj[i]
    const b = proj[i + 1]
    // Quick bounding-box reject
    if (
      (a.x < -pad && b.x < -pad) ||
      (a.x > viewW + pad && b.x > viewW + pad) ||
      (a.y < -pad && b.y < -pad) ||
      (a.y > viewH + pad && b.y > viewH + pad)
    ) {
      continue
    }
    const dx = b.x - a.x
    const dy = b.y - a.y
    const dist = Math.sqrt(dx * dx + dy * dy)
    const steps = Math.max(1, Math.min(24, Math.ceil(dist / stepPx)))
    for (let s = 0; s <= steps && beads.length < limit; s++) {
      const t = s / steps
      const sx = a.x + dx * t
      const sy = a.y + dy * t
      if (sx < -4 || sx > viewW + 4 || sy < -4 || sy > viewH + 4) continue
      const ddx = sx - lastX
      const ddy = sy - lastY
      if (ddx * ddx + ddy * ddy < 64) continue
      lastX = sx
      lastY = sy
      beads.push({x: Math.round(sx) - 3, y: Math.round(sy) - 3})
    }
  }
  const s0 = proj[0]
  const s1 = proj[proj.length - 1]
  const inView = (p) => p.x >= -14 && p.x <= viewW + 14 && p.y >= -14 && p.y <= viewH + 14
  return {
    beads,
    startPt: inView(s0) ? {x: Math.round(s0.x) - 10, y: Math.round(s0.y) - 10} : null,
    endPt: inView(s1) ? {x: Math.round(s1.x) - 10, y: Math.round(s1.y) - 10} : null
  }
}

function clipSegToBox(x0, y0, x1, y1, minX, minY, maxX, maxY) {
  const dx = x1 - x0
  const dy = y1 - y0
  let t0 = 0
  let t1 = 1
  const p = [-dx, dx, -dy, dy]
  const q = [x0 - minX, maxX - x0, y0 - minY, maxY - y0]
  for (let i = 0; i < 4; i++) {
    if (p[i] === 0) {
      if (q[i] < 0) return null
    } else {
      const r = q[i] / p[i]
      if (p[i] < 0) {
        if (r > t1) return null
        if (r > t0) t0 = r
      } else {
        if (r < t0) return null
        if (r < t1) t1 = r
      }
    }
  }
  return {x0: x0 + t0 * dx, y0: y0 + t0 * dy, x1: x0 + t1 * dx, y1: y0 + t1 * dy}
}

/**
 * Rasterize a continuous solid polyline on screen for Vela 3 & Vela 4 LVGL without canvas RAM or CSS rotate quirks.
 * Merges horizontal/vertical street runs into single bars and bridges diagonals with tightly overlapping round caps.
 */
export function sampleRouteLine(pts, centerLat, centerLon, z, viewW, viewH, src, opts) {
  const o = opts || {}
  const thick = Math.max(4, Math.min(12, Math.round(Number(o.thick) || 8)))
  const halfT = Math.floor(thick / 2)
  const limit = Math.max(16, Math.min(130, Math.round(Number(o.maxNodes) || 104)))
  const panDx = Number(o.panDx) || 0
  const panDy = Number(o.panDy) || 0
  if (!Array.isArray(pts) || pts.length < 2) {
    return {segs: [], startPt: null, endPt: null}
  }
  const cDisp = toDisplayCoord(centerLat, centerLon, src)
  const cw = latLonToWorldPx(cDisp.lat, cDisp.lon, z)
  const halfW = viewW / 2 + panDx
  const halfH = viewH / 2 + panDy
  const proj = []
  for (let i = 0; i < pts.length; i++) {
    const it = pts[i]
    if (!Array.isArray(it) || it.length < 2) continue
    const pd = toDisplayCoord(it[0], it[1], src)
    const pw = latLonToWorldPx(pd.lat, pd.lon, z)
    proj.push({x: halfW + (pw.x - cw.x), y: halfH + (pw.y - cw.y)})
  }
  if (proj.length < 2) return {segs: [], startPt: null, endPt: null}

  const clipped = []
  let hvCount = 0
  let diagPx = 0
  for (let i = 0; i < proj.length - 1; i++) {
    const c = clipSegToBox(proj[i].x, proj[i].y, proj[i + 1].x, proj[i + 1].y, -thick, -thick, viewW + thick, viewH + thick)
    if (!c) continue
    const dx = c.x1 - c.x0
    const dy = c.y1 - c.y0
    const len = Math.sqrt(dx * dx + dy * dy)
    if (len < 0.8 && clipped.length > 0) continue
    const isH = Math.abs(dy) <= 1.5
    const isV = Math.abs(dx) <= 1.5
    if (isH || isV) hvCount++
    else diagPx += len
    clipped.push({x0: c.x0, y0: c.y0, x1: c.x1, y1: c.y1, dx, dy, len, isH, isV})
  }

  const diagBudget = Math.max(14, limit - hvCount)
  const stepPx = diagPx > 0 ? Math.max(2.6, Math.min(4.2, diagPx / diagBudget)) : 3
  const minD2 = Math.pow(stepPx * 0.72, 2)
  const segs = []
  let lastX = -9999
  let lastY = -9999

  for (let i = 0; i < clipped.length && segs.length < limit; i++) {
    const sg = clipped[i]
    if (sg.isH) {
      const lx = Math.round(Math.min(sg.x0, sg.x1) - halfT)
      const ly = Math.round((sg.y0 + sg.y1) / 2 - halfT)
      const w = Math.max(thick, Math.round(Math.abs(sg.dx) + thick))
      segs.push({x: lx, y: ly, w, h: thick})
      lastX = sg.x1
      lastY = sg.y1
      continue
    }
    if (sg.isV) {
      const lx = Math.round((sg.x0 + sg.x1) / 2 - halfT)
      const ly = Math.round(Math.min(sg.y0, sg.y1) - halfT)
      const h = Math.max(thick, Math.round(Math.abs(sg.dy) + thick))
      segs.push({x: lx, y: ly, w: thick, h})
      lastX = sg.x1
      lastY = sg.y1
      continue
    }
    const steps = Math.max(1, Math.ceil(sg.len / stepPx))
    for (let s = 0; s <= steps && segs.length < limit; s++) {
      const t = s / steps
      const sx = sg.x0 + sg.dx * t
      const sy = sg.y0 + sg.dy * t
      const ddx = sx - lastX
      const ddy = sy - lastY
      if (s > 0 && s < steps && ddx * ddx + ddy * ddy < minD2) continue
      lastX = sx
      lastY = sy
      segs.push({x: Math.round(sx) - halfT, y: Math.round(sy) - halfT, w: thick, h: thick})
    }
  }

  const s0 = proj[0]
  const s1 = proj[proj.length - 1]
  const inView = (p) => p.x >= -14 && p.x <= viewW + 14 && p.y >= -14 && p.y <= viewH + 14
  return {
    segs,
    startPt: inView(s0) ? {x: Math.round(s0.x) - 11, y: Math.round(s0.y) - 11} : null,
    endPt: inView(s1) ? {x: Math.round(s1.x) - 11, y: Math.round(s1.y) - 11} : null
  }
}

/**
 * Compute optimal WGS-84 center and zoom level to frame one or more route polylines inside the visible HUD window.
 */
export function fitRouteBounds(ptsList, viewW, viewH, src, padTop, padBottom, padSide) {
  const groups = Array.isArray(ptsList) && ptsList.length > 0 && Array.isArray(ptsList[0]) && typeof ptsList[0][0] === "number" ? [ptsList] : Array.isArray(ptsList) ? ptsList : []
  let minLat = 90
  let maxLat = -90
  let minLon = 180
  let maxLon = -180
  let count = 0
  for (let g = 0; g < groups.length; g++) {
    const arr = groups[g]
    if (!Array.isArray(arr)) continue
    for (let i = 0; i < arr.length; i++) {
      const p = arr[i]
      if (!Array.isArray(p) || p.length < 2) continue
      const la = Number(p[0])
      const lo = Number(p[1])
      if (isNaN(la) || isNaN(lo)) continue
      const d = toDisplayCoord(la, lo, src)
      if (d.lat < minLat) minLat = d.lat
      if (d.lat > maxLat) maxLat = d.lat
      if (d.lon < minLon) minLon = d.lon
      if (d.lon > maxLon) maxLon = d.lon
      count++
    }
  }
  if (count === 0) return null

  const pT = Math.max(20, Number(padTop) || 92)
  const pB = Math.max(20, Number(padBottom) || 136)
  const pS = Math.max(16, Number(padSide) || 44)
  const availW = Math.max(80, (Number(viewW) || 336) - pS * 2)
  const availH = Math.max(80, (Number(viewH) || 480) - pT - pB)

  let bestZ = MAP_MIN_ZOOM
  for (let z = MAP_MAX_ZOOM; z >= MAP_MIN_ZOOM; z--) {
    const nw = latLonToWorldPx(maxLat, minLon, z)
    const se = latLonToWorldPx(minLat, maxLon, z)
    if (Math.abs(se.x - nw.x) <= availW && Math.abs(se.y - nw.y) <= availH) {
      bestZ = z
      break
    }
  }
  const nw = latLonToWorldPx(maxLat, minLon, bestZ)
  const se = latLonToWorldPx(minLat, maxLon, bestZ)
  const midWx = (nw.x + se.x) / 2
  // Shift map center slightly so the route box centers between padTop and (viewH - padBottom)
  const midWy = (nw.y + se.y) / 2 + (pB - pT) / 2
  const dispCenter = worldPxToLatLon(midWx, midWy, bestZ)
  const wgs = srcUsesGcj02(src) ? gcj02ToWgs84(dispCenter.lat, dispCenter.lon) : dispCenter
  return {lat: wgs.lat, lon: wgs.lon, z: bestZ}
}
