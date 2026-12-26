import fetch from "@system.fetch"
import {getJson, setJson} from "./storage"
import {supportsDirectFetch} from "./device"
import {haversineMeters, headingLabel} from "./map-core"
import {
  MAP_NAV_KEY,
  MAP_HIST_KEY,
  NAV_MODES,
  getNavModeMeta,
  bearingDeg,
  relativeTurnHint,
  formatEtaSec,
  buildOfflineDirectNav,
  normalizeNavPlan,
  selectNavRoute,
  evaluateNavProgress,
  loadActiveNav,
  saveActiveNav,
  clearActiveNav
} from "./map-nav-core"

export {
  MAP_NAV_KEY,
  MAP_HIST_KEY,
  NAV_MODES,
  getNavModeMeta,
  bearingDeg,
  relativeTurnHint,
  formatEtaSec,
  buildOfflineDirectNav,
  normalizeNavPlan,
  selectNavRoute,
  evaluateNavProgress,
  loadActiveNav,
  saveActiveNav,
  clearActiveNav
}

const BUILTIN_PLACES = [
  {name: "北京天安门", lat: 39.9087, lon: 116.3975, sub: "北京市东城区"},
  {name: "北京故宫博物院", lat: 39.9163, lon: 116.3972, sub: "北京市东城区"},
  {name: "北京颐和园", lat: 39.9999, lon: 116.2755, sub: "北京市海淀区"},
  {name: "北京首都机场", lat: 40.0799, lon: 116.6031, sub: "北京市顺义区"},
  {name: "上海外滩", lat: 31.2397, lon: 121.4904, sub: "上海市黄浦区"},
  {name: "上海东方明珠", lat: 31.2397, lon: 121.4998, sub: "上海市浦东新区"},
  {name: "上海人民广场", lat: 31.2304, lon: 121.4737, sub: "上海市黄浦区"},
  {name: "上海虹桥站", lat: 31.1941, lon: 121.3204, sub: "上海市闵行区"},
  {name: "广州塔", lat: 23.1065, lon: 113.3245, sub: "广州市海珠区"},
  {name: "广州珠江新城", lat: 23.1192, lon: 113.3212, sub: "广州市天河区"},
  {name: "深圳市民中心", lat: 22.5431, lon: 114.0579, sub: "深圳市福田区"},
  {name: "深圳湾公园", lat: 22.5177, lon: 113.9499, sub: "深圳市南山区"},
  {name: "香港维多利亚港", lat: 22.2932, lon: 114.1722, sub: "香港特别行政区"},
  {name: "香港中环", lat: 22.2819, lon: 114.1583, sub: "香港特别行政区"},
  {name: "杭州西湖", lat: 30.2431, lon: 120.1502, sub: "浙江省杭州市"},
  {name: "成都天府广场", lat: 30.6574, lon: 104.0658, sub: "四川省成都市"},
  {name: "成都春熙路", lat: 30.6569, lon: 104.0815, sub: "四川省成都市"},
  {name: "重庆解放碑", lat: 29.5572, lon: 106.5771, sub: "重庆市渝中区"},
  {name: "西安钟楼", lat: 34.2594, lon: 108.947, sub: "陕西省西安市"},
  {name: "南京夫子庙", lat: 32.0211, lon: 118.789, sub: "江苏省南京市"},
  {name: "武汉黄鹤楼", lat: 30.5447, lon: 114.3025, sub: "湖北省武汉市"},
  {name: "苏州观前街", lat: 31.3133, lon: 120.625, sub: "江苏省苏州市"},
  {name: "天津之眼", lat: 39.1536, lon: 117.1866, sub: "天津市红桥区"},
  {name: "青岛栈桥", lat: 36.0604, lon: 120.3189, sub: "山东省青岛市"},
  {name: "厦门鼓浪屿", lat: 24.4479, lon: 118.0672, sub: "福建省厦门市"},
  {name: "长沙五一广场", lat: 28.1947, lon: 112.9762, sub: "湖南省长沙市"},
  {name: "郑州二七广场", lat: 34.7524, lon: 113.6654, sub: "河南省郑州市"},
  {name: "沈阳故宫", lat: 41.7962, lon: 123.4557, sub: "辽宁省沈阳市"},
  {name: "哈尔滨中央大街", lat: 45.7732, lon: 126.6208, sub: "黑龙江省哈尔滨市"},
  {name: "昆明滇池", lat: 24.9602, lon: 102.6626, sub: "云南省昆明市"},
  {name: "三亚亚龙湾", lat: 18.2035, lon: 109.6391, sub: "海南省三亚市"},
  {name: "澳门大三巴", lat: 22.1974, lon: 113.5408, sub: "澳门特别行政区"}
]

export function parseCoordInput(q) {
  const m = String(q || "").trim().match(/^(-?\d+(?:\.\d+)?)\s*[,，\s]\s*(-?\d+(?:\.\d+)?)$/)
  if (!m) return null
  const a = Number(m[1])
  const b = Number(m[2])
  if (isNaN(a) || isNaN(b)) return null
  if (Math.abs(a) > 90 && Math.abs(a) <= 180 && Math.abs(b) <= 90) return {lat: b, lon: a}
  if (Math.abs(a) <= 90 && Math.abs(b) <= 180) return {lat: a, lon: b}
  return null
}

export function translateOsrmManeuver(maneuver, roadName) {
  const m = maneuver && typeof maneuver === "object" ? maneuver : {}
  const tp = String(m.type || "").toLowerCase()
  const mod = String(m.modifier || "").toLowerCase()
  const road = String(roadName || "").trim().slice(0, 14)

  if (tp === "arrive") return {turn: "到达", instr: "到达目的地"}
  if (tp === "depart") {
    const dir = m.bearing_after !== undefined ? `向${headingLabel(m.bearing_after)}` : ""
    return {turn: "出发", instr: road ? `${dir}沿${road}出发` : `${dir}出发`}
  }
  if (tp === "roundabout" || tp === "rotary") {
    const ex = m.exit ? `第${m.exit}出口` : "驶出"
    return {turn: "环岛", instr: road ? `环岛${ex}进${road}` : `经环岛${ex}`}
  }

  let turn = "直行"
  let verb = "直行"
  if (mod === "left" || mod === "sharp left") {
    turn = "左转"
    verb = mod === "sharp left" ? "左后转" : "左转"
  } else if (mod === "right" || mod === "sharp right") {
    turn = "右转"
    verb = mod === "sharp right" ? "右后转" : "右转"
  } else if (mod === "slight left") {
    turn = "左前"
    verb = "左前方直行"
  } else if (mod === "slight right") {
    turn = "右前"
    verb = "右前方直行"
  } else if (mod === "uturn") {
    turn = "掉头"
    verb = "掉头"
  }

  if (tp === "continue" || tp === "new name") {
    return {turn, instr: road ? `沿${road}${verb}` : verb}
  }
  return {turn, instr: road ? `${verb}进入${road}` : verb}
}

export function simplifyRouteCoords(lonLatArr, maxPts) {
  const limit = Math.max(12, Math.min(140, Number(maxPts) || 100))
  if (!Array.isArray(lonLatArr) || lonLatArr.length === 0) return []
  const n = lonLatArr.length
  const out = []
  if (n <= limit) {
    for (let i = 0; i < n; i++) {
      const p = lonLatArr[i]
      if (Array.isArray(p) && p.length >= 2) {
        out.push([Number(Number(p[1]).toFixed(5)), Number(Number(p[0]).toFixed(5))])
      }
    }
    return out
  }
  const step = (n - 1) / (limit - 1)
  for (let i = 0; i < limit; i++) {
    const idx = i === limit - 1 ? n - 1 : Math.round(i * step)
    const p = lonLatArr[idx]
    if (Array.isArray(p) && p.length >= 2) {
      out.push([Number(Number(p[1]).toFixed(5)), Number(Number(p[0]).toFixed(5))])
    }
  }
  return out
}

function parseSingleOsrmRoute(rt, modeMeta, fromLat, fromLon, toLat, toLon) {
  const coords = rt.geometry && Array.isArray(rt.geometry.coordinates) ? rt.geometry.coordinates : []
  const pts = simplifyRouteCoords(coords, 76)
  if (pts.length < 2) {
    pts.push([Number(fromLat.toFixed(5)), Number(fromLon.toFixed(5))])
    pts.push([Number(toLat.toFixed(5)), Number(toLon.toFixed(5))])
  }
  const rawSteps = rt.legs && rt.legs[0] && Array.isArray(rt.legs[0].steps) ? rt.legs[0].steps : []
  const steps = []
  let bestRoad = ""
  let bestRoadDist = -1
  for (let i = 0; i < rawSteps.length && steps.length < 44; i++) {
    const st = rawSteps[i]
    const loc = st.maneuver && Array.isArray(st.maneuver.location) ? st.maneuver.location : null
    if (!loc || loc.length < 2) continue
    const road = String(st.name || "").trim().slice(0, 14)
    const sd = Math.max(0, Math.round(Number(st.distance) || 0))
    if (road && sd > bestRoadDist) {
      bestRoadDist = sd
      bestRoad = road
    }
    const tr = translateOsrmManeuver(st.maneuver, road)
    steps.push({
      lat: Number(Number(loc[1]).toFixed(5)),
      lon: Number(Number(loc[0]).toFixed(5)),
      distM: sd,
      durS: Math.max(0, Math.round(Number(st.duration) || 0)),
      turn: tr.turn,
      instr: tr.instr,
      road
    })
  }
  const distM = Math.max(1, Math.round(Number(rt.distance) || haversineMeters(fromLat, fromLon, toLat, toLon)))
  const durS = Math.max(15, Math.round(Number(rt.duration) || distM / modeMeta.speedMps))
  if (steps.length === 0) {
    steps.push({
      lat: Number(toLat.toFixed(5)),
      lon: Number(toLon.toFixed(5)),
      distM,
      durS,
      turn: "到达",
      instr: "到达目的地",
      road: ""
    })
  }
  return {
    label: "推荐",
    via: bestRoad ? `经${bestRoad}` : `${steps.length}个路口`,
    isOfflineDirect: false,
    totalDistM: distM,
    totalDurS: durS,
    pts,
    steps
  }
}

export function parseOsrmResponse(json, destName, mode, fromLat, fromLon, toLat, toLon) {
  if (!json || !Array.isArray(json.routes) || json.routes.length === 0) return null
  const meta = getNavModeMeta(mode)
  const routes = []
  for (let i = 0; i < json.routes.length && routes.length < 3; i++) {
    const rt = json.routes[i]
    if (!rt || typeof rt !== "object") continue
    const item = parseSingleOsrmRoute(rt, meta, fromLat, fromLon, toLat, toLon)
    // Deduplicate identical routes returned by OSRM
    let dup = false
    for (let j = 0; j < routes.length; j++) {
      if (Math.abs(routes[j].totalDistM - item.totalDistM) < 20 && routes[j].via === item.via && routes[j].pts.length === item.pts.length) {
        dup = true
        break
      }
    }
    if (!dup) routes.push(item)
  }
  if (routes.length === 0) return null
  let minDist = routes[0].totalDistM
  let minDistIdx = 0
  for (let i = 1; i < routes.length; i++) {
    if (routes[i].totalDistM < minDist) {
      minDist = routes[i].totalDistM
      minDistIdx = i
    }
  }
  for (let i = 0; i < routes.length; i++) {
    if (i === 0) routes[i].label = "推荐"
    else if (i === minDistIdx && minDist < routes[0].totalDistM - 30) routes[i].label = "最短"
    else routes[i].label = `方案${i + 1}`
  }
  const primary = routes[0]
  return {
    id: "nav_" + Date.now(),
    phase: "preview",
    destName: String(destName || "目的地").trim().slice(0, 20) || "目的地",
    destLat: Number(Number(toLat).toFixed(6)),
    destLon: Number(Number(toLon).toFixed(6)),
    fromLat: Number(Number(fromLat).toFixed(6)),
    fromLon: Number(Number(fromLon).toFixed(6)),
    mode: meta.id,
    selectedIdx: 0,
    isOfflineDirect: false,
    totalDistM: primary.totalDistM,
    totalDurS: primary.totalDurS,
    pts: primary.pts,
    steps: primary.steps,
    routes,
    createdAt: Date.now()
  }
}

export function loadSearchHistory(cb) {
  getJson(MAP_HIST_KEY, [], (arr) => {
    const list = Array.isArray(arr) ? arr.filter((x) => x && x.name && !isNaN(Number(x.lat))) : []
    if (typeof cb === "function") cb(list)
  })
}

export function pushSearchHistory(item, cb) {
  if (!item || !item.name || isNaN(Number(item.lat)) || isNaN(Number(item.lon))) {
    if (typeof cb === "function") cb([])
    return
  }
  const clean = {
    name: String(item.name).trim().slice(0, 20),
    lat: Number(Number(item.lat).toFixed(6)),
    lon: Number(Number(item.lon).toFixed(6)),
    sub: String(item.sub || "").trim().slice(0, 22)
  }
  loadSearchHistory((cur) => {
    const next = [clean].concat(cur.filter((x) => x.name !== clean.name)).slice(0, 8)
    setJson(MAP_HIST_KEY, next, () => typeof cb === "function" && cb(next))
  })
}

function fetchJson(url, cb) {
  if (!fetch || typeof fetch.fetch !== "function" || !supportsDirectFetch()) {
    cb(false, null, "unsupported")
    return
  }
  try {
    fetch.fetch({
      url,
      method: "GET",
      header: {
        Accept: "application/json",
        "User-Agent": "Mozilla/5.0 (Linux; Android 14) SparkBox/1.0"
      },
      responseType: "text",
      success(res) {
        if (!res || Number(res.code) < 200 || Number(res.code) >= 300 || !res.data) {
          cb(false, null, `http_${res ? res.code : 0}`)
          return
        }
        try {
          const obj = typeof res.data === "string" ? JSON.parse(res.data) : res.data
          cb(true, obj, "")
        } catch (e) {
          cb(false, null, "json")
        }
      },
      fail(data, code) {
        cb(false, null, `${code || data || "net"}`)
      }
    })
  } catch (e) {
    cb(false, null, "exc")
  }
}

export function searchLocalPlaces(query) {
  const q = String(query || "").trim().toLowerCase()
  if (!q) return []
  const coord = parseCoordInput(q)
  if (coord) {
    return [{name: `${coord.lat.toFixed(4)},${coord.lon.toFixed(4)}`, lat: coord.lat, lon: coord.lon, sub: "自定义经纬度"}]
  }
  const hits = []
  for (let i = 0; i < BUILTIN_PLACES.length && hits.length < 6; i++) {
    const p = BUILTIN_PLACES[i]
    if (p.name.toLowerCase().indexOf(q) >= 0 || p.sub.toLowerCase().indexOf(q) >= 0) {
      hits.push({name: p.name, lat: p.lat, lon: p.lon, sub: p.sub})
    }
  }
  return hits
}

export function searchPlacesViaFetch(query, cb) {
  const q = String(query || "").trim()
  const localHits = searchLocalPlaces(q)
  const coord = parseCoordInput(q)
  if (coord) {
    cb(true, localHits, "coord")
    return
  }
  const qEnc = encodeURIComponent(q)
  const merged = localHits.slice()
  const addUnique = (name, lat, lon, sub) => {
    if (!name || isNaN(lat) || isNaN(lon) || merged.length >= 8) return
    for (let i = 0; i < merged.length; i++) {
      if (merged[i].name === name || haversineMeters(merged[i].lat, merged[i].lon, lat, lon) < 120) return
    }
    merged.push({
      name: String(name).trim().slice(0, 20),
      lat: Number(Number(lat).toFixed(6)),
      lon: Number(Number(lon).toFixed(6)),
      sub: String(sub || "").trim().slice(0, 22)
    })
  }

  const tryNominatim = (hadNet) => {
    const nomUrl = `https://nominatim.openstreetmap.org/search?format=json&limit=5&accept-language=zh-CN&q=${qEnc}`
    fetchJson(nomUrl, (ok2, d2, err2) => {
      if (ok2 && Array.isArray(d2)) {
        for (let i = 0; i < d2.length; i++) {
          const it = d2[i]
          const disp = String(it.name || it.display_name || "").split(",")[0].trim()
          const parts = String(it.display_name || "").split(",")
          const sub = parts.slice(1, 3).join(" ").trim()
          addUnique(disp || q, Number(it.lat), Number(it.lon), sub || "OSM 地点")
        }
      }
      cb(merged.length > 0 || hadNet || ok2, merged, ok2 ? "nominatim" : hadNet ? "openmeteo" : err2)
    })
  }

  const omUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${qEnc}&count=5&language=zh&format=json`
  fetchJson(omUrl, (ok1, d1) => {
    if (ok1 && d1 && Array.isArray(d1.results)) {
      for (let i = 0; i < d1.results.length; i++) {
        const r = d1.results[i]
        const sub = [r.admin1, r.country].filter(Boolean).join(" ")
        addUnique(r.name, Number(r.latitude), Number(r.longitude), sub || "城市地点")
      }
    }
    if (merged.length >= 4) {
      cb(true, merged, "openmeteo")
    } else {
      tryNominatim(ok1)
    }
  })
}

export function fetchRouteViaFetch(fromLat, fromLon, toLat, toLon, mode, destName, cb) {
  const m = getNavModeMeta(mode).id
  const fossProf = m === "car" ? "routed-car" : m === "bike" ? "routed-bike" : "routed-foot"
  const fossMode = m === "car" ? "driving" : m === "bike" ? "bike" : "foot"
  const coordStr = `${Number(fromLon).toFixed(6)},${Number(fromLat).toFixed(6)};${Number(toLon).toFixed(6)},${Number(toLat).toFixed(6)}`
  const url1 = `https://routing.openstreetmap.de/${fossProf}/route/v1/${fossMode}/${coordStr}?alternatives=true&overview=simplified&geometries=geojson&steps=true`
  const osrmProf = m === "car" ? "driving" : m === "bike" ? "cycling" : "foot"
  const url2 = `https://router.project-osrm.org/route/v1/${osrmProf}/${coordStr}?alternatives=true&overview=simplified&geometries=geojson&steps=true`

  fetchJson(url1, (ok1, d1, err1) => {
    if (ok1) {
      const parsed = parseOsrmResponse(d1, destName, m, fromLat, fromLon, toLat, toLon)
      if (parsed) {
        cb(true, parsed, "fossgis")
        return
      }
    }
    fetchJson(url2, (ok2, d2, err2) => {
      if (ok2) {
        const parsed = parseOsrmResponse(d2, destName, m, fromLat, fromLon, toLat, toLon)
        if (parsed) {
          cb(true, parsed, "osrm")
          return
        }
      }
      cb(false, null, err2 || err1 || "route_fail")
    })
  })
}
