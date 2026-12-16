/**
 * Responsive screen geometry calculator for FATEX imaball across all Xiaomi Vela devices:
 * - Pill-shaped Band (e.g. 192x490, top/bottom semicircular caps r=96)
 * - Rect Band Pro (e.g. 336x480, baseline)
 * - Wide/Tall Rect Watch (e.g. Redmi Watch 4 390x450, Redmi Watch 5 432x514)
 * - Circular S-series Watch (e.g. Watch S3/S4 466x466, 454x454, 480x480)
 */

function normProfile(prof) {
  const w = Number(prof && prof.width) || 336
  const h = Number(prof && prof.height) || 480
  let shape = prof && prof.shape ? String(prof.shape) : "rect"
  if (shape !== "pill" && shape !== "circle" && shape !== "rect") {
    const ratio = w / h
    if (Math.abs(ratio - 1) < 0.08 && w >= 400) shape = "circle"
    else if (w <= 240 && h >= 380) shape = "pill"
    else shape = "rect"
  }
  return { w, h, shape }
}

export function computeGameLayout(prof) {
  const { w, h, shape } = normProfile(prof)

  if (shape === "pill") {
    const hpBarH = 14
    const hpBarY = 44
    const hpBarMaxW = Math.max(116, Math.min(144, w - 50))
    const hpBarX = Math.floor((w - hpBarMaxW) / 2)

    const borderPx = 10
    const arenaOuterX = 0
    const arenaOuterY = 64
    const arenaOuterW = w
    const bottomAreaReserve = 114
    const arenaOuterH = Math.max(220, h - arenaOuterY - bottomAreaReserve)
    const playW = arenaOuterW - borderPx * 2
    const playH = arenaOuterH - borderPx * 2

    const bottomY = arenaOuterY + arenaOuterH + 8
    const bottomW = Math.max(140, w - 28)
    const bottomX = Math.floor((w - bottomW) / 2)
    const bottomH = 54
    const btnW = Math.floor((bottomW - 10) / 2)
    const btnH = 44

    return {
      shape,
      screenW: w,
      screenH: h,
      arenaOuterX,
      arenaOuterY,
      arenaOuterW,
      arenaOuterH,
      borderPx,
      playW,
      playH,
      hpBarX,
      hpBarY,
      hpBarH,
      hpBarMaxW,
      bottomX,
      bottomY,
      bottomW,
      bottomH,
      btnW,
      btnH,
      btnFontSize: 18,
      floorFontSize: 30,
      ballSize: 18,
      treasureSize: 20,
      monsterScale: 0.78,
      monsterSpacing: 14,
      maxMonstersPerRow: 3,
      treasureMarginX: 14,
      treasureMarginY: 36,
      treasureMinSpacing: 22,
      gateH: 30,
      evacSize: 38,
      moveSpeed: 3,
      modalTitleW: Math.max(150, w - 24),
      modalTitleFont: 22,
      modalBtnsW: Math.max(150, w - 24),
      modalBtnW: Math.floor((Math.max(150, w - 24) - 12) / 2),
      modalBtnH: 48,
      modalBtnFont: 18
    }
  }

  if (shape === "circle") {
    const s = Math.min(w, h)
    const hpBarH = 14
    const hpBarY = Math.round(s * 0.095)
    const hpBarMaxW = Math.round(s * 0.44)
    const hpBarX = Math.round((w - hpBarMaxW) / 2)

    const borderPx = 12
    const arenaOuterY = hpBarY + hpBarH + 8
    const arenaOuterW = Math.round(s * 0.635)
    const arenaOuterH = Math.round(s * 0.6)
    const arenaOuterX = Math.round((w - arenaOuterW) / 2)
    const playW = arenaOuterW - borderPx * 2
    const playH = arenaOuterH - borderPx * 2

    const bottomY = arenaOuterY + arenaOuterH + 8
    const bottomW = Math.round(s * 0.52)
    const bottomX = Math.round((w - bottomW) / 2)
    const bottomH = 54
    const btnW = Math.floor((bottomW - 14) / 2)
    const btnH = 48

    return {
      shape,
      screenW: w,
      screenH: h,
      arenaOuterX,
      arenaOuterY,
      arenaOuterW,
      arenaOuterH,
      borderPx,
      playW,
      playH,
      hpBarX,
      hpBarY,
      hpBarH,
      hpBarMaxW,
      bottomX,
      bottomY,
      bottomW,
      bottomH,
      btnW,
      btnH,
      btnFontSize: 22,
      floorFontSize: 36,
      ballSize: 22,
      treasureSize: 22,
      monsterScale: 0.9,
      monsterSpacing: 22,
      maxMonstersPerRow: 4,
      treasureMarginX: 20,
      treasureMarginY: 36,
      treasureMinSpacing: 30,
      gateH: 34,
      evacSize: 44,
      moveSpeed: 4,
      modalTitleW: Math.round(s * 0.62),
      modalTitleFont: 30,
      modalBtnsW: Math.round(s * 0.56),
      modalBtnW: Math.floor((Math.round(s * 0.56) - 18) / 2),
      modalBtnH: 54,
      modalBtnFont: 24
    }
  }

  // Rect screens: 336x480 (Band 9/10 Pro), 390x450 (RW4), 432x514 (RW5), etc.
  const isLargeRect = w >= 390
  const bottomH = w === 336 && h === 480 ? 80 : Math.round(Math.min(88, Math.max(76, h * 0.165)))
  const borderPx = 20
  const arenaOuterX = 0
  const arenaOuterY = 0
  const arenaOuterW = w
  const arenaOuterH = h - bottomH
  const playW = arenaOuterW - borderPx * 2
  const playH = arenaOuterH - borderPx * 2
  const btnW = w === 336 ? 130 : Math.min(176, Math.floor((w - 52) / 2))
  const btnH = isLargeRect ? 60 : 56

  return {
    shape: "rect",
    screenW: w,
    screenH: h,
    arenaOuterX,
    arenaOuterY,
    arenaOuterW,
    arenaOuterH,
    borderPx,
    playW,
    playH,
    hpBarX: 0,
    hpBarY: 0,
    hpBarH: 20,
    hpBarMaxW: w,
    bottomX: 0,
    bottomY: arenaOuterH,
    bottomW: w,
    bottomH,
    btnW,
    btnH,
    btnFontSize: isLargeRect ? 30 : 28,
    floorFontSize: isLargeRect ? 48 : 45,
    ballSize: isLargeRect ? 26 : 24,
    treasureSize: isLargeRect ? 28 : 25,
    monsterScale: isLargeRect ? 1.08 : 1,
    monsterSpacing: isLargeRect ? 36 : 30,
    maxMonstersPerRow: 4,
    treasureMarginX: isLargeRect ? 36 : 30,
    treasureMarginY: isLargeRect ? 54 : 50,
    treasureMinSpacing: isLargeRect ? 46 : 40,
    gateH: isLargeRect ? 44 : 40,
    evacSize: isLargeRect ? 56 : 50,
    moveSpeed: isLargeRect ? 5 : 4,
    modalTitleW: Math.min(340, w - 56),
    modalTitleFont: isLargeRect ? 42 : 40,
    modalBtnsW: Math.min(320, w - 56),
    modalBtnW: Math.min(144, Math.floor((Math.min(320, w - 56) - 24) / 2)),
    modalBtnH: 62,
    modalBtnFont: 28
  }
}

export function computeBattleLayout(prof) {
  const { w, h, shape } = normProfile(prof)

  if (shape === "pill") {
    const playX = 6
    const playY = 68
    const playW = Math.max(160, w - 12)
    const playH = Math.max(240, h - playY - 114)
    const bottomY = playY + playH + 8
    const bottomW = Math.max(140, w - 28)
    const bottomX = Math.floor((w - bottomW) / 2)
    const bottomH = 54
    const btnW = Math.floor((bottomW - 10) / 2)
    const btnH = 44

    return {
      shape,
      screenW: w,
      screenH: h,
      playX,
      playY,
      playW,
      playH,
      showArenaFrame: true,
      hpBarW: 12,
      ballSize: 18,
      ballMargin: 14,
      playerLeft: 14,
      shieldLeft: 46,
      shieldW: 6,
      shieldH: 62,
      bulletSize: 8,
      bulletSpeed: 6,
      aiScale: 0.72,
      ammoLeft: 16,
      ammoFontSize: 22,
      screenHalfX: playX + playW / 2,
      bottomX,
      bottomY,
      bottomW,
      bottomH,
      btnW,
      btnH,
      btnFontSize: 18,
      modalTitleW: Math.max(150, w - 24),
      modalTitleFont: 22,
      modalBtnsW: Math.max(150, w - 24),
      modalBtnW: Math.floor((Math.max(150, w - 24) - 12) / 2),
      modalSingleBtnW: Math.max(120, w - 48),
      modalBtnH: 48,
      modalBtnFont: 18
    }
  }

  if (shape === "circle") {
    const s = Math.min(w, h)
    const playW = Math.round(s * 0.645)
    const playH = Math.round(s * 0.6)
    const playX = Math.round((w - playW) / 2)
    const playY = Math.round(s * 0.14)
    const bottomY = playY + playH + 10
    const bottomW = Math.round(s * 0.52)
    const bottomX = Math.round((w - bottomW) / 2)
    const bottomH = 54
    const btnW = Math.floor((bottomW - 14) / 2)
    const btnH = 48

    return {
      shape,
      screenW: w,
      screenH: h,
      playX,
      playY,
      playW,
      playH,
      showArenaFrame: true,
      hpBarW: 18,
      ballSize: 22,
      ballMargin: 18,
      playerLeft: 18,
      shieldLeft: Math.round(playW * 0.215),
      shieldW: 7,
      shieldH: Math.round(playH * 0.22),
      bulletSize: 9,
      bulletSpeed: 9,
      aiScale: 0.9,
      ammoLeft: 24,
      ammoFontSize: 26,
      screenHalfX: playX + playW / 2,
      bottomX,
      bottomY,
      bottomW,
      bottomH,
      btnW,
      btnH,
      btnFontSize: 22,
      modalTitleW: Math.round(s * 0.62),
      modalTitleFont: 30,
      modalBtnsW: Math.round(s * 0.56),
      modalBtnW: Math.floor((Math.round(s * 0.56) - 18) / 2),
      modalSingleBtnW: 164,
      modalBtnH: 54,
      modalBtnFont: 24
    }
  }

  // Rect screens: 336x480 (Band 9/10 Pro), 390x450 (RW4), 432x514 (RW5), etc.
  const isLargeRect = w >= 390
  const bottomH = w === 336 && h === 480 ? 80 : Math.round(Math.min(88, Math.max(76, h * 0.165)))
  const playW = w
  const playH = h - bottomH
  const btnW = w === 336 ? 150 : Math.min(186, Math.floor((w - 36) / 2))
  const btnH = isLargeRect ? 60 : 56

  return {
    shape: "rect",
    screenW: w,
    screenH: h,
    playX: 0,
    playY: 0,
    playW,
    playH,
    showArenaFrame: false,
    hpBarW: 24,
    ballSize: isLargeRect ? 26 : 24,
    ballMargin: isLargeRect ? 20 : 16,
    playerLeft: isLargeRect ? 20 : 16,
    shieldLeft: w === 336 ? 70 : Math.round(playW * 0.21),
    shieldW: 8,
    shieldH: w === 336 && h === 480 ? 80 : Math.round(playH * 0.2),
    bulletSize: isLargeRect ? 11 : 10,
    bulletSpeed: Math.max(9, Math.round(10 * (playW / 336))),
    aiScale: isLargeRect ? 1.08 : 1,
    ammoLeft: 30,
    ammoFontSize: isLargeRect ? 34 : 32,
    screenHalfX: playW / 2,
    bottomX: 0,
    bottomY: playH,
    bottomW: w,
    bottomH,
    btnW,
    btnH,
    btnFontSize: isLargeRect ? 32 : 30,
    modalTitleW: Math.min(340, w - 56),
    modalTitleFont: isLargeRect ? 42 : 40,
    modalBtnsW: Math.min(320, w - 56),
    modalBtnW: Math.min(144, Math.floor((Math.min(320, w - 56) - 24) / 2)),
    modalSingleBtnW: 180,
    modalBtnH: 62,
    modalBtnFont: 28
  }
}
