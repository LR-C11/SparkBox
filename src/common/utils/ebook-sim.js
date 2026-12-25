/**
 * Low-memory Pagination & Simulated Page-Turn Geometry for Xiaomi Vela E-Book Reader.
 * Pure JS, zero DOM dependencies, compatible with pill-shaped / rect / circle screens.
 */

function charWidthUnits(ch) {
  const cp = ch.charCodeAt(0)
  if (cp <= 0x20) return 0.42
  if (cp <= 0x7f) return 0.56
  return 1.02
}

export function getSimLayout(prof) {
  const p = prof || {}
  const w = Math.max(180, Number(p.width) || 336)
  const h = Math.max(300, Number(p.height) || 480)
  const isPill = !!p.isPill
  const isCircle = !!p.isCircle
  const padH = isPill ? 10 : isCircle ? 48 : 18
  const padV = isPill ? 12 : isCircle ? 40 : 16
  return {w, h, padH, padV, isPill, isCircle}
}

export function paginateChapterForSim(paras, title, prof, fontSize, lineHeight) {
  const lay = getSimLayout(prof)
  const w = lay.w
  const h = lay.h
  const isPill = lay.isPill
  const isCircle = lay.isCircle
  const fs = Math.max(16, Number(fontSize) || 26)
  const lh = Math.max(22, Number(lineHeight) || Math.round(fs * 1.52))

  const padX = lay.padH
  const barH = isPill ? 24 : 28
  const contentW = Math.max(110, w - padX * 2)
  const contentH = Math.max(140, h - lay.padV * 2 - barH * 2 - 10)

  // Conservative 0.95 factor prevents accidental soft-wrap overflow on MiSans
  const maxUnits = Math.max(6, (contentW * 0.95) / fs)
  const fullLines = Math.max(4, Math.floor(contentH / lh))
  const firstLines = Math.max(3, fullLines - 2)

  const src = Array.isArray(paras) && paras.length ? paras : ["（暂无正文）"]
  const visualLines = []
  for (let i = 0; i < src.length; i++) {
    const raw = String(src[i] || "").trim()
    if (!raw) continue
    const paraText = "\u3000\u3000" + raw
    let cur = ""
    let units = 0
    for (let j = 0; j < paraText.length; j++) {
      const ch = paraText.charAt(j)
      const u = charWidthUnits(ch)
      const isClosePunct = "，。、！？；：）」』".indexOf(ch) >= 0
      const limit = isClosePunct ? maxUnits + 0.65 : maxUnits
      if (cur && units + u > limit) {
        visualLines.push(cur)
        cur = ch
        units = u
      } else {
        cur += ch
        units += u
      }
    }
    if (cur) visualLines.push(cur)
  }

  if (!visualLines.length) {
    return [{isFirst: true, title: String(title || ""), text: "（暂无正文）"}]
  }

  const pages = []
  let idx = 0
  while (idx < visualLines.length) {
    const isFirst = pages.length === 0
    const cap = isFirst ? firstLines : fullLines
    const chunk = visualLines.slice(idx, idx + cap)
    pages.push({
      isFirst,
      title: String(title || ""),
      text: chunk.join("\n")
    })
    idx += cap
  }
  return pages
}

export function calcCurlMetrics(curlX, stageW) {
  const w = Math.max(180, Number(stageW) || 336)
  const x = Math.max(0, Math.min(w, Math.round(Number(curlX) || 0)))
  const progress = Math.max(0, Math.min(1, 1 - x / w))
  const arch = Math.sin(progress * Math.PI)
  const maxFlap = Math.min(68, Math.max(32, Math.round(w * 0.21)))
  const rawFlap = Math.round(arch * maxFlap)
  const flapW = Math.min(x, rawFlap)
  const flapLeft = Math.max(0, x - flapW)
  const hiW = Math.max(0, Math.round(flapW * 0.34))
  const hiLeft = flapLeft + Math.round(flapW * 0.18)
  const shadow1W = Math.min(w - x, Math.max(0, Math.round(arch * 8)))
  const shadow2W = Math.min(w - x, Math.max(0, Math.round(arch * 20)))
  const underShade = Number(((1 - progress) * 0.34).toFixed(2))
  const shadow1Op = Number((arch * 0.42).toFixed(2))
  const shadow2Op = Number((arch * 0.2).toFixed(2))
  return {
    curlX: x,
    flapW,
    flapLeft,
    hiW,
    hiLeft,
    shadow1W,
    shadow2W,
    underShade,
    shadow1Op,
    shadow2Op
  }
}
