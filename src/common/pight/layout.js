const MAX_TILE = 72
const MIN_OVERVIEW_TILE = 14

function detectDeviceMode(width, height, screenShape) {
  if (screenShape === "circle" || Math.abs(width - height) <= 8) {
    return "circle"
  }
  if (screenShape === "pill-shaped" || width / height < 0.55) {
    return "pill"
  }
  return "rect"
}

function clamp(val, minVal, maxVal) {
  if (val < minVal) return minVal
  if (val > maxVal) return maxVal
  return val
}

function rectFitsCircle(rx, ry, rw, rh, cx, cy, maxR) {
  const maxR2 = maxR * maxR
  const corners = [
    [rx, ry],
    [rx + rw, ry],
    [rx, ry + rh],
    [rx + rw, ry + rh]
  ]
  for (let i = 0; i < corners.length; i++) {
    const dx = corners[i][0] - cx
    const dy = corners[i][1] - cy
    if (dx * dx + dy * dy > maxR2) {
      return false
    }
  }
  return true
}

function computeFrame(W, H, mode) {
  if (mode === "circle") {
    const D = Math.min(W, H) - 16
    return {
      x: Math.round((W - D) / 2),
      y: Math.round((H - D) / 2),
      w: D,
      h: D,
      borderRadius: Math.floor(D / 2),
      borderWidth: 3
    }
  }
  if (mode === "pill") {
    const pad = 6
    const fw = W - pad * 2
    const fh = H - pad * 2
    return {
      x: pad,
      y: pad,
      w: fw,
      h: fh,
      borderRadius: Math.floor(fw / 2),
      borderWidth: 3
    }
  }
  const pad = 10
  return {
    x: pad,
    y: pad,
    w: W - pad * 2,
    h: H - pad * 2,
    borderRadius: Math.max(16, Math.round(Math.min(W, H) * 0.068)),
    borderWidth: 3
  }
}

function computeHomeLayout(screenWidth, screenHeight, screenShape) {
  const W = Math.max(120, Math.round(screenWidth || 466))
  const H = Math.max(120, Math.round(screenHeight || 466))
  const mode = detectDeviceMode(W, H, screenShape)
  const frame = computeFrame(W, H, mode)

  if (mode === "pill") {
    const btnW = W - 32
    const heroSize = clamp(Math.round(W * 0.36), 64, 78)
    const heroRing = heroSize + 10
    const titleFont = clamp(Math.round(W * 0.145), 24, 34)
    const startH = clamp(Math.round(H * 0.095), 42, 50)
    const subH = clamp(Math.round(H * 0.084), 38, 46)
    const blockH = heroRing + 10 + 44 + startH + 12 + subH + 10 + subH
    const topStart = Math.max(Math.round(W * 0.24), Math.round((H - blockH) / 2))
    const heroY = topStart
    const titleY = heroY + heroRing + 10
    const startY = titleY + 44
    const guideY = startY + startH + 12
    const selectY = guideY + subH + 10
    const btnX = Math.round((W - btnW) / 2)

    return {
      screenWidth: W,
      screenHeight: H,
      mode: mode,
      frame: frame,
      showSideIcons: false,
      heroIconSize: heroSize,
      sideIconSize: 0,
      heroRingRadius: Math.floor(heroRing / 2),
      heroRow: {x: Math.round((W - heroRing) / 2), y: heroY, w: heroRing, h: heroRing},
      titleBox: {x: 14, y: titleY, w: W - 28, fontSize: titleFont},
      startBtn: {x: btnX, y: startY, w: btnW, h: startH, fontSize: clamp(Math.round(W * 0.095), 17, 22)},
      guideBtn: {x: btnX, y: guideY, w: btnW, h: subH, fontSize: clamp(Math.round(W * 0.088), 16, 20)},
      selectBtn: {x: btnX, y: selectY, w: btnW, h: subH, fontSize: clamp(Math.round(W * 0.088), 16, 20)}
    }
  }

  if (mode === "circle") {
    const D = frame.w
    const s = D / 450
    const heroSize = Math.round(74 * s)
    const heroRing = heroSize + 10
    const startW = Math.round(256 * s)
    const startH = Math.round(52 * s)
    const subGap = Math.round(14 * s)
    const subW = Math.floor((startW - subGap) / 2)
    const subH = Math.round(46 * s)
    const totalH = heroRing + Math.round(10 * s) + Math.round(52 * s) + startH + Math.round(14 * s) + subH
    const heroY = Math.round((H - totalH) / 2)
    const titleY = heroY + heroRing + Math.round(10 * s)
    const startY = titleY + Math.round(52 * s)
    const subRowY = startY + startH + Math.round(14 * s)
    const startX = Math.round((W - startW) / 2)

    return {
      screenWidth: W,
      screenHeight: H,
      mode: mode,
      frame: frame,
      showSideIcons: false,
      heroIconSize: heroSize,
      sideIconSize: 0,
      heroRingRadius: Math.floor(heroRing / 2),
      heroRow: {x: Math.round((W - heroRing) / 2), y: heroY, w: heroRing, h: heroRing},
      titleBox: {x: Math.round(W * 0.18), y: titleY, w: Math.round(W * 0.64), fontSize: clamp(Math.round(34 * s), 28, 38)},
      startBtn: {x: startX, y: startY, w: startW, h: startH, fontSize: clamp(Math.round(22 * s), 19, 24)},
      guideBtn: {x: startX, y: subRowY, w: subW, h: subH, fontSize: clamp(Math.round(18 * s), 16, 21)},
      selectBtn: {x: startX + subW + subGap, y: subRowY, w: subW, h: subH, fontSize: clamp(Math.round(18 * s), 16, 21)}
    }
  }

  // rect (Band Pro, Redmi Watch)
  const minDim = Math.min(W, H)
  const heroSize = clamp(Math.round(minDim * 0.19), 62, 80)
  const heroRing = heroSize + 10
  const startW = Math.min(280, W - 44)
  const startH = clamp(Math.round(H * 0.115), 48, 58)
  const subGap = 12
  const subW = Math.floor((startW - subGap) / 2)
  const subH = clamp(Math.round(H * 0.098), 42, 50)
  const totalH = heroRing + 12 + 50 + startH + 14 + subH
  const topY = Math.max(20, Math.round((H - totalH) / 2))
  const heroY = topY
  const titleY = heroY + heroRing + 12
  const startY = titleY + 50
  const subRowY = startY + startH + 14
  const startX = Math.round((W - startW) / 2)

  return {
    screenWidth: W,
    screenHeight: H,
    mode: mode,
    frame: frame,
    showSideIcons: false,
    heroIconSize: heroSize,
    sideIconSize: 0,
    heroRingRadius: Math.floor(heroRing / 2),
    heroRow: {x: Math.round((W - heroRing) / 2), y: heroY, w: heroRing, h: heroRing},
    titleBox: {x: 20, y: titleY, w: W - 40, fontSize: clamp(Math.round(minDim * 0.092), 28, 36)},
    startBtn: {x: startX, y: startY, w: startW, h: startH, fontSize: clamp(Math.round(minDim * 0.056), 19, 23)},
    guideBtn: {x: startX, y: subRowY, w: subW, h: subH, fontSize: clamp(Math.round(minDim * 0.048), 16, 20)},
    selectBtn: {x: startX + subW + subGap, y: subRowY, w: subW, h: subH, fontSize: clamp(Math.round(minDim * 0.048), 16, 20)}
  }
}

function computeGuideLayout(screenWidth, screenHeight, screenShape) {
  const W = Math.max(120, Math.round(screenWidth || 466))
  const H = Math.max(120, Math.round(screenHeight || 466))
  const mode = detectDeviceMode(W, H, screenShape)
  const frame = computeFrame(W, H, mode)

  if (mode === "circle") {
    const D = frame.w
    const headerW = Math.round(W * 0.48)
    const headerH = 38
    const headerX = Math.round((W - headerW) / 2)
    const headerY = Math.round(H * 0.095)
    const listW = Math.round(W * 0.66)
    const listX = Math.round((W - listW) / 2)
    const listY = headerY + headerH + 6
    const bottomSafe = Math.round(H * 0.145)
    const listH = Math.max(120, H - listY - bottomSafe)
    const cardW = listW - 12
    const pad = 10

    return {
      screenWidth: W,
      screenHeight: H,
      mode: mode,
      frame: frame,
      header: {
        x: headerX,
        y: headerY,
        w: headerW,
        h: headerH,
        backW: 36,
        backH: 36,
        titleFont: clamp(Math.round(D * 0.052), 20, 24)
      },
      listRect: {x: listX, y: listY, w: listW, h: listH},
      card: {
        cardW: cardW,
        pad: pad,
        textW: cardW - pad * 2 - 6,
        iconSize: 32,
        topRowH: 36,
        titleFont: 18,
        descFont: 15,
        descLineH: 21,
        topSpacer: 8,
        bottomSpacer: 20,
        ctaW: Math.min(200, cardW - 24),
        ctaH: 44
      }
    }
  }

  if (mode === "pill") {
    const headerW = Math.round(W * 0.74)
    const headerH = 34
    const headerX = Math.round((W - headerW) / 2)
    const headerY = Math.round(W * 0.22)
    const listX = 10
    const listW = W - 20
    const listY = headerY + headerH + 8
    const bottomArc = Math.round(W * 0.2)
    const listH = Math.max(160, H - listY - bottomArc)
    const cardW = listW - 8
    const pad = 8

    return {
      screenWidth: W,
      screenHeight: H,
      mode: mode,
      frame: frame,
      header: {
        x: headerX,
        y: headerY,
        w: headerW,
        h: headerH,
        backW: 32,
        backH: 32,
        titleFont: clamp(Math.round(W * 0.095), 17, 21)
      },
      listRect: {x: listX, y: listY, w: listW, h: listH},
      card: {
        cardW: cardW,
        pad: pad,
        textW: cardW - pad * 2 - 6,
        iconSize: 24,
        topRowH: 28,
        titleFont: 15,
        descFont: 14,
        descLineH: 20,
        topSpacer: 8,
        bottomSpacer: Math.round(W * 0.22),
        ctaW: cardW - 16,
        ctaH: 42
      }
    }
  }

  // rect
  const headerX = 18
  const headerY = 16
  const headerW = W - 36
  const headerH = 40
  const listX = 14
  const listY = headerY + headerH + 8
  const listW = W - 28
  const listH = Math.max(160, H - listY - 18)
  const cardW = listW - 10
  const pad = 10

  return {
    screenWidth: W,
    screenHeight: H,
    mode: mode,
    frame: frame,
    header: {
      x: headerX,
      y: headerY,
      w: headerW,
      h: headerH,
      backW: 38,
      backH: 38,
      titleFont: clamp(Math.round(Math.min(W, H) * 0.062), 20, 24)
    },
    listRect: {x: listX, y: listY, w: listW, h: listH},
    card: {
      cardW: cardW,
      pad: pad,
      textW: cardW - pad * 2 - 6,
      iconSize: 32,
      topRowH: 36,
      titleFont: 18,
      descFont: 15,
      descLineH: 21,
      topSpacer: 6,
      bottomSpacer: 18,
      ctaW: Math.min(220, cardW - 28),
      ctaH: 46
    }
  }
}

function computeLayout(screenWidth, screenHeight, screenShape, bounds, zoomedOpt) {
  const W = Math.max(120, Math.round(screenWidth || 466))
  const H = Math.max(120, Math.round(screenHeight || 466))
  const mode = detectDeviceMode(W, H, screenShape)
  const cols = bounds && bounds.cols ? bounds.cols : 3
  const rows = bounds && bounds.rows ? bounds.rows : 3

  let frame
  let viewport
  let safeRect
  let btnSize
  let minTapTile
  let zoomTileTarget

  if (mode === "circle") {
    const D = Math.min(W, H) - 16
    const fx = Math.round((W - D) / 2)
    const fy = Math.round((H - D) / 2)
    frame = {
      x: fx,
      y: fy,
      w: D,
      h: D,
      borderRadius: Math.floor(D / 2),
      borderWidth: 3
    }
    btnSize = clamp(Math.round(D * 0.082), 32, 40)
    const topHudY = Math.round(H * 0.088)
    const bottomHudY = H - Math.round(H * 0.088) - btnSize
    const vpTop = topHudY + btnSize + 4
    const vpBottom = bottomHudY - 4
    viewport = {
      x: fx + 4,
      y: vpTop,
      w: D - 8,
      h: Math.max(80, vpBottom - vpTop),
      radius: 0
    }
    safeRect = {
      x: fx + 20,
      y: viewport.y + 6,
      w: D - 40,
      h: Math.max(80, viewport.h - 12),
      topHudY: topHudY,
      bottomHudY: bottomHudY
    }
    minTapTile = 52
    zoomTileTarget = 58
  } else if (mode === "pill") {
    const pad = 6
    const fw = W - pad * 2
    const fh = H - pad * 2
    frame = {
      x: pad,
      y: pad,
      w: fw,
      h: fh,
      borderRadius: Math.floor(fw / 2),
      borderWidth: 3
    }
    btnSize = clamp(Math.round(W * 0.165), 30, 38)
    const topHudY = Math.round(W * 0.24)
    const bottomMargin = Math.round(W * 0.22)
    const bottomHudY = H - bottomMargin - btnSize
    const vpTop = topHudY + btnSize + 5
    const vpBottom = bottomHudY - 5
    viewport = {
      x: 9,
      y: vpTop,
      w: W - 18,
      h: Math.max(80, vpBottom - vpTop),
      radius: 12
    }
    safeRect = {
      x: 15,
      y: viewport.y + 6,
      w: W - 30,
      h: Math.max(80, viewport.h - 12),
      topHudY: topHudY,
      bottomHudY: bottomHudY
    }
    minTapTile = 44
    zoomTileTarget = 52
  } else {
    const pad = 10
    frame = {
      x: pad,
      y: pad,
      w: W - pad * 2,
      h: H - pad * 2,
      borderRadius: Math.max(16, Math.round(Math.min(W, H) * 0.068)),
      borderWidth: 3
    }
    btnSize = clamp(Math.round(Math.min(W, H) * 0.105), 32, 42)
    const topHudY = 18
    const vpTop = topHudY + btnSize + 5
    const vpBottom = H - 13
    viewport = {
      x: 13,
      y: vpTop,
      w: W - 26,
      h: Math.max(80, vpBottom - vpTop),
      radius: 12
    }
    safeRect = {
      x: 20,
      y: viewport.y + 6,
      w: W - 40,
      h: Math.max(80, viewport.h - 12),
      topHudY: topHudY,
      bottomHudY: H - 18 - btnSize
    }
    minTapTile = 52
    zoomTileTarget = clamp(Math.round(Math.min(W, H) * 0.165), 56, 62)
  }

  // Compute maximum tileSize that fits the whole board safely inside safeRect (and circle radius if circle)
  let fitTile = MIN_OVERVIEW_TILE
  const cx = W / 2
  const cy = H / 2
  const maxCircleR = mode === "circle" ? frame.w / 2 - 20 : 0
  const safeMidY = Math.round(safeRect.y + safeRect.h / 2)
  const boardCenterY = mode === "circle" ? Math.round(H / 2) : safeMidY

  for (let t = MAX_TILE; t >= MIN_OVERVIEW_TILE; t--) {
    const bw = cols * t
    const bh = rows * t
    const bx = Math.round(cx - bw / 2)
    const by = Math.round(boardCenterY - bh / 2)

    if (bx < safeRect.x || bx + bw > safeRect.x + safeRect.w) continue
    if (by < safeRect.y || by + bh > safeRect.y + safeRect.h) continue
    if (mode === "circle" && !rectFitsCircle(bx, by, bw, bh, cx, cy, maxCircleR)) continue

    fitTile = t
    break
  }

  const canZoomToggle = fitTile < minTapTile
  const zoomed = canZoomToggle
    ? typeof zoomedOpt === "boolean"
      ? zoomedOpt
      : true
    : false
  const tileSize = zoomed ? Math.max(fitTile, zoomTileTarget) : fitTile
  const matPad = Math.min(6, Math.max(4, Math.round(tileSize * 0.1)))

  const boardW = cols * tileSize
  const boardH = rows * tileSize
  const boardBaseX = Math.round(cx - boardW / 2)
  const boardBaseY = Math.round(boardCenterY - boardH / 2)

  // Pan limits when zoomed: allow corner tiles to reach the safe center on circle/rect/pill
  const inscribedCircleSide = Math.round(maxCircleR * Math.SQRT2)
  const panViewW = mode === "circle" ? inscribedCircleSide : safeRect.w
  const panViewH = mode === "circle" ? Math.min(safeRect.h, inscribedCircleSide) : safeRect.h
  const maxPanX =
    zoomed && boardW > panViewW
      ? Math.round((boardW - panViewW) / 2 + 14)
      : 0
  const maxPanY =
    zoomed && boardH > panViewH
      ? Math.round((boardH - panViewH) / 2 + 14)
      : 0

  // HUD button positions inside safe chords
  let menuBtn
  let levelPill
  let undoBtn
  let resetBtn
  let zoomBtn = null
  const pillW = mode === "pill" ? 68 : mode === "circle" ? 76 : 78
  const pillH = btnSize

  if (mode === "circle") {
    const gap = 7
    const totalW = btnSize * 3 + pillW + gap * 3
    let curX = Math.round((W - totalW) / 2)
    const y = safeRect.topHudY
    menuBtn = {x: curX, y: y, w: btnSize, h: btnSize}
    curX += btnSize + gap
    levelPill = {x: curX, y: y + Math.round((btnSize - pillH) / 2), w: pillW, h: pillH}
    curX += pillW + gap
    undoBtn = {x: curX, y: y, w: btnSize, h: btnSize}
    curX += btnSize + gap
    resetBtn = {x: curX, y: y, w: btnSize, h: btnSize}
    if (canZoomToggle) {
      zoomBtn = {
        x: Math.round((W - btnSize) / 2),
        y: safeRect.bottomHudY,
        w: btnSize,
        h: btnSize
      }
    }
  } else if (mode === "pill") {
    const gap = 5
    const topW = btnSize * 2 + pillW + gap * 2
    let topX = Math.round((W - topW) / 2)
    const ty = safeRect.topHudY
    menuBtn = {x: topX, y: ty, w: btnSize, h: btnSize}
    topX += btnSize + gap
    levelPill = {x: topX, y: ty + Math.round((btnSize - pillH) / 2), w: pillW, h: pillH}
    topX += pillW + gap
    resetBtn = {x: topX, y: ty, w: btnSize, h: btnSize}

    const by = safeRect.bottomHudY
    if (canZoomToggle) {
      const botGap = 12
      const botW = btnSize * 2 + botGap
      const bx = Math.round((W - botW) / 2)
      undoBtn = {x: bx, y: by, w: btnSize, h: btnSize}
      zoomBtn = {x: bx + btnSize + botGap, y: by, w: btnSize, h: btnSize}
    } else {
      undoBtn = {x: Math.round((W - btnSize) / 2), y: by, w: btnSize, h: btnSize}
    }
  } else {
    const gap = 8
    const ty = safeRect.topHudY
    menuBtn = {x: 18, y: ty, w: btnSize, h: btnSize}
    levelPill = {
      x: 18 + btnSize + gap,
      y: ty + Math.round((btnSize - pillH) / 2),
      w: pillW,
      h: pillH
    }
    resetBtn = {x: W - 18 - btnSize, y: ty, w: btnSize, h: btnSize}
    undoBtn = {x: resetBtn.x - gap - btnSize, y: ty, w: btnSize, h: btnSize}
    if (canZoomToggle) {
      zoomBtn = {x: undoBtn.x - gap - btnSize, y: ty, w: btnSize, h: btnSize}
    }
  }

  return {
    screenWidth: W,
    screenHeight: H,
    mode: mode,
    frame: frame,
    viewport: viewport,
    safeRect: safeRect,
    fitTile: fitTile,
    tileSize: tileSize,
    matPad: matPad,
    canZoomToggle: canZoomToggle,
    zoomed: zoomed,
    boardBaseX: boardBaseX,
    boardBaseY: boardBaseY,
    boardW: boardW,
    boardH: boardH,
    maxPanX: maxPanX,
    maxPanY: maxPanY,
    hud: {
      btnSize: btnSize,
      menuBtn: menuBtn,
      levelPill: levelPill,
      undoBtn: undoBtn,
      resetBtn: resetBtn,
      zoomBtn: zoomBtn
    }
  }
}

function clampPan(panX, panY, layout) {
  return {
    panX: clamp(Math.round(panX || 0), -layout.maxPanX, layout.maxPanX),
    panY: clamp(Math.round(panY || 0), -layout.maxPanY, layout.maxPanY)
  }
}

function screenToGrid(clientX, clientY, layout, panX, panY) {
  const ox = layout.boardBaseX + (panX || 0)
  const oy = layout.boardBaseY + (panY || 0)
  const gx = Math.floor((clientX - ox) / layout.tileSize)
  const gy = Math.floor((clientY - oy) / layout.tileSize)
  return {gx: gx, gy: gy}
}

export {
  detectDeviceMode,
  computeLayout,
  computeHomeLayout,
  computeGuideLayout,
  clampPan,
  screenToGrid
}
