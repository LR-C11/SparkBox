import {getJson, setJson, removeKey} from "./storage"
import {haversineMeters, formatDistMeters, headingLabel} from "./map-core"

export const MAP_NAV_KEY = "map_nav"
export const MAP_HIST_KEY = "map_hist"

export const NAV_MODES = [
  {id: "foot", label: "步行", speedMps: 1.35},
  {id: "bike", label: "骑行", speedMps: 4.2},
  {id: "car", label: "驾车", speedMps: 11.0}
]

export function getNavModeMeta(mode) {
  const m = String(mode || "foot").toLowerCase()
  for (let i = 0; i < NAV_MODES.length; i++) {
    if (NAV_MODES[i].id === m) return NAV_MODES[i]
  }
  return NAV_MODES[0]
}

export function bearingDeg(lat1, lon1, lat2, lon2) {
  const r1 = (lat1 * Math.PI) / 180
  const r2 = (lat2 * Math.PI) / 180
  const dLon = ((lon2 - lon1) * Math.PI) / 180
  const y = Math.sin(dLon) * Math.cos(r2)
  const x = Math.cos(r1) * Math.sin(r2) - Math.sin(r1) * Math.cos(r2) * Math.cos(dLon)
  return ((Math.atan2(y, x) * 180) / Math.PI + 360) % 360
}

export function relativeTurnHint(targetBearing, compassDeg) {
  if (typeof compassDeg !== "number" || isNaN(compassDeg)) {
    return `向${headingLabel(targetBearing)}`
  }
  const diff = (((targetBearing - compassDeg) % 360) + 540) % 360 - 180
  if (diff >= -22 && diff <= 22) return "正前方"
  if (diff > 22 && diff <= 68) return "右前方"
  if (diff > 68 && diff <= 115) return "向右转"
  if (diff > 115 && diff <= 158) return "右后方"
  if (diff < -22 && diff >= -68) return "左前方"
  if (diff < -68 && diff >= -115) return "向左转"
  if (diff < -115 && diff >= -158) return "左后方"
  return "向后转"
}

export function formatEtaSec(sec) {
  const s = Math.max(0, Math.round(Number(sec) || 0))
  const mins = Math.max(1, Math.round(s / 60))
  if (mins < 60) return `${mins}分钟`
  const h = Math.floor(mins / 60)
  const rm = mins % 60
  return rm > 0 ? `${h}时${rm}分` : `${h}小时`
}

export function buildOfflineDirectNav(destName, fromLat, fromLon, toLat, toLon, mode, phase) {
  const meta = getNavModeMeta(mode)
  const distM = Math.max(1, Math.round(haversineMeters(fromLat, fromLon, toLat, toLon)))
  const durS = Math.max(15, Math.round(distM / meta.speedMps))
  const brg = bearingDeg(fromLat, fromLon, toLat, toLon)
  const pts = [
    [Number(Number(fromLat).toFixed(5)), Number(Number(fromLon).toFixed(5))],
    [Number(Number(toLat).toFixed(5)), Number(Number(toLon).toFixed(5))]
  ]
  const steps = [
    {
      lat: Number(Number(toLat).toFixed(5)),
      lon: Number(Number(toLon).toFixed(5)),
      distM,
      durS,
      turn: "罗盘",
      instr: `向${headingLabel(brg)}直行至目的地`,
      road: ""
    }
  ]
  return {
    id: "nav_" + Date.now(),
    phase: phase === "active" ? "active" : "preview",
    destName: String(destName || "目的地").trim().slice(0, 20) || "目的地",
    destLat: Number(Number(toLat).toFixed(6)),
    destLon: Number(Number(toLon).toFixed(6)),
    fromLat: Number(Number(fromLat).toFixed(6)),
    fromLon: Number(Number(fromLon).toFixed(6)),
    mode: meta.id,
    selectedIdx: 0,
    isOfflineDirect: true,
    totalDistM: distM,
    totalDurS: durS,
    pts,
    steps,
    routes: [
      {
        label: "罗盘直线",
        via: `向${headingLabel(brg)}直行`,
        isOfflineDirect: true,
        totalDistM: distM,
        totalDurS: durS,
        pts,
        steps
      }
    ],
    createdAt: Date.now()
  }
}

export function normalizeNavPlan(raw) {
  if (!raw || typeof raw !== "object" || isNaN(Number(raw.destLat)) || isNaN(Number(raw.destLon))) {
    return null
  }
  const meta = getNavModeMeta(raw.mode)
  const destLat = Number(raw.destLat)
  const destLon = Number(raw.destLon)
  const fromLat = isNaN(Number(raw.fromLat)) ? destLat : Number(raw.fromLat)
  const fromLon = isNaN(Number(raw.fromLon)) ? destLon : Number(raw.fromLon)
  let routes = []
  if (Array.isArray(raw.routes) && raw.routes.length > 0) {
    for (let i = 0; i < raw.routes.length && routes.length < 3; i++) {
      const r = raw.routes[i]
      if (!r || !Array.isArray(r.pts) || r.pts.length < 2) continue
      routes.push({
        label: String(r.label || (i === 0 ? "推荐" : `方案${i + 1}`)).slice(0, 8),
        via: String(r.via || "").slice(0, 14),
        isOfflineDirect: !!r.isOfflineDirect,
        totalDistM: Math.max(1, Math.round(Number(r.totalDistM) || 0)),
        totalDurS: Math.max(15, Math.round(Number(r.totalDurS) || 60)),
        pts: r.pts,
        steps: Array.isArray(r.steps) ? r.steps : []
      })
    }
  }
  if (routes.length === 0) {
    const pts =
      Array.isArray(raw.pts) && raw.pts.length >= 2
        ? raw.pts
        : [
            [Number(fromLat.toFixed(5)), Number(fromLon.toFixed(5))],
            [Number(destLat.toFixed(5)), Number(destLon.toFixed(5))]
          ]
    const distM = Math.max(1, Math.round(Number(raw.totalDistM) || haversineMeters(fromLat, fromLon, destLat, destLon)))
    const durS = Math.max(15, Math.round(Number(raw.totalDurS) || distM / meta.speedMps))
    routes.push({
      label: raw.isOfflineDirect ? "罗盘直线" : "推荐",
      via: "",
      isOfflineDirect: !!raw.isOfflineDirect,
      totalDistM: distM,
      totalDurS: durS,
      pts,
      steps: Array.isArray(raw.steps) ? raw.steps : []
    })
  }
  const idx = Math.max(0, Math.min(routes.length - 1, Math.round(Number(raw.selectedIdx) || 0)))
  const sel = routes[idx]
  return {
    id: String(raw.id || "nav_" + Date.now()),
    phase: raw.phase === "active" ? "active" : "preview",
    destName: String(raw.destName || "目的地").trim().slice(0, 20) || "目的地",
    destLat,
    destLon,
    fromLat,
    fromLon,
    mode: meta.id,
    selectedIdx: idx,
    isOfflineDirect: !!sel.isOfflineDirect,
    totalDistM: sel.totalDistM,
    totalDurS: sel.totalDurS,
    pts: sel.pts,
    steps: sel.steps,
    routes,
    createdAt: Number(raw.createdAt) || Date.now()
  }
}

export function selectNavRoute(plan, idx) {
  const norm = normalizeNavPlan(plan)
  if (!norm) return null
  const nextIdx = Math.max(0, Math.min(norm.routes.length - 1, Math.round(Number(idx) || 0)))
  norm.selectedIdx = nextIdx
  const sel = norm.routes[nextIdx]
  norm.isOfflineDirect = !!sel.isOfflineDirect
  norm.totalDistM = sel.totalDistM
  norm.totalDurS = sel.totalDurS
  norm.pts = sel.pts
  norm.steps = sel.steps
  return norm
}

export function evaluateNavProgress(nav, curLat, curLon, curStepIdx, compassDeg) {
  if (!nav || typeof nav !== "object") return null
  const meta = getNavModeMeta(nav.mode)
  const pts = Array.isArray(nav.pts) ? nav.pts : []
  let minPtM = 999999
  let closestPtIdx = 0
  for (let i = 0; i < pts.length; i++) {
    const d = haversineMeters(curLat, curLon, pts[i][0], pts[i][1])
    if (d < minPtM) {
      minPtM = d
      closestPtIdx = i
    }
  }

  const remDestM = Math.round(haversineMeters(curLat, curLon, nav.destLat, nav.destLon))
  if (remDestM <= 25) {
    return {
      arrived: true,
      stepIdx: Math.max(0, (nav.steps ? nav.steps.length : 1) - 1),
      closestPtIdx: Math.max(0, pts.length - 1),
      turn: "到达",
      nextDistStr: "0m",
      instr: `已到达 ${nav.destName}`,
      nextStepHint: "",
      headline: `已到达 ${nav.destName}`,
      subline: "点击结束完成本次导航",
      remDistM: 0,
      remDurS: 0,
      nextDistM: 0,
      offRoute: false,
      approachTurn: false
    }
  }

  if (nav.isOfflineDirect || !Array.isArray(nav.steps) || nav.steps.length === 0) {
    const brg = bearingDeg(curLat, curLon, nav.destLat, nav.destLon)
    const rel = relativeTurnHint(brg, compassDeg)
    const durS = Math.max(15, Math.round(remDestM / meta.speedMps))
    const dStr = formatDistMeters(remDestM)
    return {
      arrived: false,
      stepIdx: 0,
      closestPtIdx: 0,
      turn: "罗盘",
      nextDistStr: dStr,
      instr: `${rel}直行`,
      nextStepHint: "",
      headline: `${rel} ${dStr}`,
      subline: `离线罗盘 · ${headingLabel(brg)}${Math.round(brg)}° · ${formatEtaSec(durS)}`,
      remDistM: remDestM,
      remDurS: durS,
      nextDistM: remDestM,
      offRoute: false,
      approachTurn: false
    }
  }

  const steps = nav.steps
  let idx = Math.max(0, Math.min(steps.length - 1, Number(curStepIdx) || 0))
  for (let k = idx; k < Math.min(steps.length - 1, idx + 2); k++) {
    const dCur = haversineMeters(curLat, curLon, steps[k].lat, steps[k].lon)
    if (dCur <= 16) {
      idx = k + 1
    } else if (k === 0 && steps[0].turn === "出发" && steps.length > 1) {
      idx = 1
    }
  }
  const activeStep = steps[idx] || steps[steps.length - 1]
  const nextDistM = Math.round(haversineMeters(curLat, curLon, activeStep.lat, activeStep.lon))
  const nextDistStr = formatDistMeters(nextDistM)

  let remM = nextDistM
  for (let i = idx; i < steps.length - 1; i++) {
    remM += Math.max(0, Number(steps[i].distM) || 0)
  }
  if (remM < remDestM) remM = remDestM
  const remDurS = Math.max(15, Math.round(remM / meta.speedMps))
  const offRoute = pts.length >= 2 && minPtM > 85
  const afterStep = idx + 1 < steps.length ? steps[idx + 1] : null
  const nextStepHint = afterStep && afterStep.turn ? `随后${afterStep.turn}` : ""
  const instr = activeStep.instr || "直行"

  return {
    arrived: false,
    stepIdx: idx,
    closestPtIdx,
    turn: offRoute ? "偏航" : activeStep.turn || "直行",
    nextDistStr,
    instr,
    nextStepHint,
    headline: `${nextDistStr} ${instr}`,
    subline: offRoute
      ? `偏离 ${formatDistMeters(minPtM)} · 点此重算`
      : `剩 ${formatDistMeters(remM)} · ${formatEtaSec(remDurS)}${nextStepHint ? " · " + nextStepHint : ""}`,
    remDistM: remM,
    remDurS,
    nextDistM,
    offRoute,
    approachTurn: nextDistM <= 40 && nextDistM > 5 && activeStep.turn !== "直行"
  }
}

export function loadActiveNav(cb) {
  getJson(MAP_NAV_KEY, null, (nav) => {
    const valid = normalizeNavPlan(nav)
    if (typeof cb === "function") cb(valid)
  })
}

export function saveActiveNav(nav, cb) {
  const norm = normalizeNavPlan(nav)
  if (!norm) {
    clearActiveNav(cb)
    return
  }
  setJson(MAP_NAV_KEY, norm, (ok) => typeof cb === "function" && cb(!!ok))
}

export function clearActiveNav(cb) {
  removeKey(MAP_NAV_KEY, (ok) => typeof cb === "function" && cb(!!ok))
}
