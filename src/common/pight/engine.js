const DIRS = {
  u: {dx: 0, dy: -1, opp: "d"},
  d: {dx: 0, dy: 1, opp: "u"},
  l: {dx: -1, dy: 0, opp: "r"},
  r: {dx: 1, dy: 0, opp: "l"}
}

const ORTHO = [
  {dx: 0, dy: -1},
  {dx: 0, dy: 1},
  {dx: -1, dy: 0},
  {dx: 1, dy: 0}
]

function railSpriteKey(dirA, dirB) {
  const pair = [dirA, dirB].sort().join("")
  if (pair === "lr") return "h"
  if (pair === "du") return "v"
  if (pair === "ru") return "ur"
  if (pair === "lu") return "ul"
  if (pair === "dr") return "dr"
  if (pair === "dl") return "dl"
  return "h"
}

function dirBetween(ax, ay, bx, by) {
  if (bx === ax + 1 && by === ay) return "r"
  if (bx === ax - 1 && by === ay) return "l"
  if (bx === ax && by === ay + 1) return "d"
  if (bx === ax && by === ay - 1) return "u"
  return null
}

function buildRailModels(rawRails) {
  const rails = []
  const cellMap = {}
  const entryMap = {}

  for (let rIdx = 0; rIdx < rawRails.length; rIdx++) {
    const raw = rawRails[rIdx]
    const path = raw.path.map((pt) => [pt[0], pt[1]])
    const startPt = path[0]
    const endPt = path[path.length - 1]
    const startOpenDir = raw.startOpenDir
    const endOpenDir = raw.endOpenDir
    const sd = DIRS[startOpenDir]
    const ed = DIRS[endOpenDir]
    const startApproach = [startPt[0] + sd.dx, startPt[1] + sd.dy]
    const endApproach = [endPt[0] + ed.dx, endPt[1] + ed.dy]

    const tiles = []
    for (let i = 0; i < path.length; i++) {
      const cur = path[i]
      let d1
      let d2
      if (path.length === 1) {
        d1 = startOpenDir
        d2 = endOpenDir
      } else if (i === 0) {
        d1 = startOpenDir
        d2 = dirBetween(cur[0], cur[1], path[1][0], path[1][1])
      } else if (i === path.length - 1) {
        d1 = dirBetween(cur[0], cur[1], path[i - 1][0], path[i - 1][1])
        d2 = endOpenDir
      } else {
        d1 = dirBetween(cur[0], cur[1], path[i - 1][0], path[i - 1][1])
        d2 = dirBetween(cur[0], cur[1], path[i + 1][0], path[i + 1][1])
      }
      const kind = railSpriteKey(d1, d2)
      const tile = {x: cur[0], y: cur[1], kind: kind, key: cur[0] + "," + cur[1]}
      tiles.push(tile)
      cellMap[tile.key] = {railIdx: rIdx, tile: tile}
    }

    const forwardSteps = path.concat([[endApproach[0], endApproach[1]]])
    const reverseSteps = path
      .slice()
      .reverse()
      .concat([[startApproach[0], startApproach[1]]])

    const startEntryKey = startPt[0] + "," + startPt[1] + ":" + sd.opp
    entryMap[startEntryKey] = {
      railIdx: rIdx,
      steps: forwardSteps,
      exitX: endApproach[0],
      exitY: endApproach[1]
    }

    const endEntryKey = endPt[0] + "," + endPt[1] + ":" + ed.opp
    entryMap[endEntryKey] = {
      railIdx: rIdx,
      steps: reverseSteps,
      exitX: startApproach[0],
      exitY: startApproach[1]
    }

    rails.push({
      id: "r" + rIdx,
      path: path,
      tiles: tiles,
      startOpenDir: startOpenDir,
      endOpenDir: endOpenDir
    })
  }

  return {
    rails: rails,
    railCellMap: cellMap,
    railEntryMap: entryMap
  }
}

function createLevelState(levelDef) {
  const railInfo = buildRailModels(levelDef.rails || [])
  const blocks = (levelDef.blocks || []).map((b, idx) => {
    return {
      id: "b" + idx,
      type: b.type,
      x: b.x,
      y: b.y,
      dir: b.dir || null,
      sticky: Boolean(b.sticky),
      electric: Boolean(b.electric),
      extended: false
    }
  })

  return {
    levelId: levelDef.id,
    theme: levelDef.theme,
    bounds: {cols: levelDef.bounds.cols, rows: levelDef.bounds.rows},
    playBounds: {
      minX: levelDef.playBounds.minX,
      minY: levelDef.playBounds.minY,
      maxX: levelDef.playBounds.maxX,
      maxY: levelDef.playBounds.maxY
    },
    goal: {x: levelDef.goal.x, y: levelDef.goal.y},
    blocks: blocks,
    rails: railInfo.rails,
    railCellMap: railInfo.railCellMap,
    railEntryMap: railInfo.railEntryMap,
    lit: false,
    won: false
  }
}

function cloneState(state) {
  return {
    levelId: state.levelId,
    theme: state.theme,
    bounds: {cols: state.bounds.cols, rows: state.bounds.rows},
    playBounds: {
      minX: state.playBounds.minX,
      minY: state.playBounds.minY,
      maxX: state.playBounds.maxX,
      maxY: state.playBounds.maxY
    },
    goal: {x: state.goal.x, y: state.goal.y},
    blocks: state.blocks.map((b) => ({
      id: b.id,
      type: b.type,
      x: b.x,
      y: b.y,
      dir: b.dir,
      sticky: b.sticky,
      electric: b.electric,
      extended: b.extended
    })),
    rails: state.rails,
    railCellMap: state.railCellMap,
    railEntryMap: state.railEntryMap,
    lit: state.lit,
    won: state.won
  }
}

function getOccupiedCells(block) {
  const cells = [{x: block.x, y: block.y}]
  if (block.type === "piston" && block.extended) {
    const d = DIRS[block.dir]
    cells.push({x: block.x + d.dx, y: block.y + d.dy})
  }
  return cells
}

function getBlockAt(state, x, y) {
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i]
    const cells = getOccupiedCells(b)
    for (let j = 0; j < cells.length; j++) {
      if (cells[j].x === x && cells[j].y === y) {
        return b
      }
    }
  }
  return null
}

function getStickyFaceTarget(piston) {
  if (piston.type !== "piston" || !piston.sticky) return null
  const d = DIRS[piston.dir]
  const dist = piston.extended ? 2 : 1
  return {x: piston.x + d.dx * dist, y: piston.y + d.dy * dist}
}

function isInPlayBounds(state, x, y) {
  const pb = state.playBounds
  return x >= pb.minX && x <= pb.maxX && y >= pb.minY && y <= pb.maxY
}

function moveDirCode(dx, dy) {
  if (dx === 1 && dy === 0) return "r"
  if (dx === -1 && dy === 0) return "l"
  if (dx === 0 && dy === 1) return "d"
  if (dx === 0 && dy === -1) return "u"
  return null
}

function computeMoveGroup(state, seedBlocks, mdx, mdy, anchorPistonId) {
  if (!seedBlocks || seedBlocks.length === 0) {
    return {blocked: false, group: [], railRide: null, tntIds: []}
  }

  const anchorPiston = anchorPistonId ? findBlockById(state, anchorPistonId) : null
  let vacatingX = null
  let vacatingY = null
  if (anchorPiston && anchorPiston.type === "piston" && anchorPiston.extended) {
    const ad = DIRS[anchorPiston.dir]
    if (mdx === -ad.dx && mdy === -ad.dy) {
      vacatingX = anchorPiston.x + ad.dx
      vacatingY = anchorPiston.y + ad.dy
    }
  }

  const queue = []
  const seen = {}
  const dirCode = moveDirCode(mdx, mdy)

  function enqueue(b) {
    if (!b) return true
    if (b.id === anchorPistonId || b.type === "hazard") return false
    if (!seen[b.id]) {
      seen[b.id] = true
      queue.push(b)
    }
    return true
  }

  for (let i = 0; i < seedBlocks.length; i++) {
    if (!enqueue(seedBlocks[i])) {
      return {
        blocked: true,
        group: [],
        railRide: null,
        tntIds: collectTntIds(seedBlocks)
      }
    }
  }

  // First pass: expand full sticky + push chain to discover if it's a single block entering a rail
  let head = 0
  let blocked = false
  let pendingRailCandidate = null

  while (head < queue.length) {
    const b = queue[head++]
    const cells = getOccupiedCells(b)

    // 1. Check forward target cells for push
    for (let i = 0; i < cells.length; i++) {
      const nx = cells[i].x + mdx
      const ny = cells[i].y + mdy
      if (!isInPlayBounds(state, nx, ny)) {
        blocked = true
        continue
      }

      const key = nx + "," + ny
      if (state.railCellMap[key]) {
        const entry = state.railEntryMap[key + ":" + dirCode]
        if (
          entry &&
          !b.extended &&
          isInPlayBounds(state, entry.exitX, entry.exitY) &&
          !getBlockAt(state, entry.exitX, entry.exitY)
        ) {
          if (!pendingRailCandidate) {
            pendingRailCandidate = {block: b, entry: entry}
          }
        } else {
          blocked = true
        }
        continue
      }

      if (vacatingX !== null && nx === vacatingX && ny === vacatingY) {
        continue
      }

      const occ = getBlockAt(state, nx, ny)
      if (occ && occ.id !== b.id) {
        if (!enqueue(occ)) {
          blocked = true
        }
      }
    }

    // 2. Green block sticky 4-neighbors
    if (b.type === "green") {
      for (let k = 0; k < ORTHO.length; k++) {
        const nb = getBlockAt(state, b.x + ORTHO[k].dx, b.y + ORTHO[k].dy)
        if (nb && nb.id !== b.id && nb.id !== anchorPistonId && nb.type !== "hazard") {
          enqueue(nb)
        }
      }
    }

    // 3. Any green block orthogonally adjacent to any cell of b
    for (let i = 0; i < cells.length; i++) {
      for (let k = 0; k < ORTHO.length; k++) {
        const nb = getBlockAt(state, cells[i].x + ORTHO[k].dx, cells[i].y + ORTHO[k].dy)
        if (nb && nb.id !== b.id && nb.id !== anchorPistonId && nb.type === "green") {
          enqueue(nb)
        }
      }
    }

    // 4. If b is a sticky piston, stick to block in front of its sticky face
    const stickyTarget = getStickyFaceTarget(b)
    if (stickyTarget) {
      const nb = getBlockAt(state, stickyTarget.x, stickyTarget.y)
      if (nb && nb.id !== b.id && nb.id !== anchorPistonId && nb.type !== "hazard") {
        enqueue(nb)
      }
    }

    // 5. If another extended sticky piston's sticky face is latched onto any cell of b, drag that piston along
    for (let pIdx = 0; pIdx < state.blocks.length; pIdx++) {
      const p = state.blocks[pIdx]
      if (p.id === b.id || p.id === anchorPistonId || p.type !== "piston" || !p.sticky || !p.extended) {
        continue
      }
      const pf = getStickyFaceTarget(p)
      for (let i = 0; i < cells.length; i++) {
        if (pf && pf.x === cells[i].x && pf.y === cells[i].y) {
          enqueue(p)
          break
        }
      }
    }
  }

  // Rail rides only apply when a single non-extended block moves cleanly onto an open rail end
  if (pendingRailCandidate) {
    if (queue.length === 1 && !blocked) {
      return {
        blocked: false,
        group: [],
        railRide: {
          blockId: pendingRailCandidate.block.id,
          steps: pendingRailCandidate.entry.steps,
          exitX: pendingRailCandidate.entry.exitX,
          exitY: pendingRailCandidate.entry.exitY
        },
        tntIds: []
      }
    }
    blocked = true
  }

  if (blocked) {
    return {
      blocked: true,
      group: [],
      railRide: null,
      tntIds: collectTntIds(queue)
    }
  }

  return {
    blocked: false,
    group: queue,
    railRide: null,
    tntIds: []
  }
}

function collectTntIds(blocks) {
  const ids = []
  for (let i = 0; i < blocks.length; i++) {
    if (blocks[i].type === "tnt") {
      ids.push(blocks[i].id)
    }
  }
  return ids
}

function explodeTnts(state, tntIds) {
  const blasts = []
  const removed = {}

  for (let i = 0; i < tntIds.length; i++) {
    const tntBlock = findBlockById(state, tntIds[i])
    if (!tntBlock) continue
    blasts.push({x: tntBlock.x, y: tntBlock.y})
    removed[tntBlock.id] = true

    for (let k = 0; k < ORTHO.length; k++) {
      const tx = tntBlock.x + ORTHO[k].dx
      const ty = tntBlock.y + ORTHO[k].dy
      if (isInPlayBounds(state, tx, ty)) {
        blasts.push({x: tx, y: ty})
      }
      const victim = getBlockAt(state, tx, ty)
      if (victim) {
        removed[victim.id] = true
      }
    }
  }

  state.blocks = state.blocks.filter((b) => !removed[b.id])
  return blasts
}

function findBlockById(state, id) {
  for (let i = 0; i < state.blocks.length; i++) {
    if (state.blocks[i].id === id) return state.blocks[i]
  }
  return null
}

function attemptPistonExtend(state, piston) {
  const d = DIRS[piston.dir]
  const tx = piston.x + d.dx
  const ty = piston.y + d.dy
  if (!isInPlayBounds(state, tx, ty)) {
    return {extended: false, blocked: true, railRide: null, blasts: []}
  }

  // Extended piston head cannot occupy a rail tile
  if (state.railCellMap[tx + "," + ty]) {
    return {extended: false, blocked: true, railRide: null, blasts: []}
  }

  const frontBlock = getBlockAt(state, tx, ty)
  if (!frontBlock) {
    piston.extended = true
    return {extended: true, blocked: false, railRide: null, blasts: []}
  }

  const res = computeMoveGroup(state, [frontBlock], d.dx, d.dy, piston.id)
  if (res.blocked) {
    const blasts = res.tntIds.length > 0 ? explodeTnts(state, res.tntIds) : []
    return {extended: false, blocked: true, railRide: null, blasts: blasts}
  }

  if (res.railRide) {
    const rider = findBlockById(state, res.railRide.blockId)
    if (rider) {
      rider.x = res.railRide.exitX
      rider.y = res.railRide.exitY
    }
    piston.extended = true
    return {extended: true, blocked: false, railRide: res.railRide, blasts: []}
  }

  for (let i = 0; i < res.group.length; i++) {
    res.group[i].x += d.dx
    res.group[i].y += d.dy
  }
  piston.extended = true
  return {extended: true, blocked: false, railRide: null, blasts: []}
}

function attemptPistonRetract(state, piston) {
  if (!piston.extended) {
    return {retracted: false, railRide: null, blasts: []}
  }

  const d = DIRS[piston.dir]
  if (!piston.sticky) {
    piston.extended = false
    return {retracted: true, railRide: null, blasts: []}
  }

  const targetX = piston.x + d.dx * 2
  const targetY = piston.y + d.dy * 2
  const frontBlock = getBlockAt(state, targetX, targetY)
  if (!frontBlock) {
    piston.extended = false
    return {retracted: true, railRide: null, blasts: []}
  }

  const res = computeMoveGroup(state, [frontBlock], -d.dx, -d.dy, piston.id)
  if (res.blocked) {
    piston.extended = false
    const blasts = res.tntIds.length > 0 ? explodeTnts(state, res.tntIds) : []
    return {retracted: true, railRide: null, blasts: blasts}
  }

  if (res.railRide) {
    const rider = findBlockById(state, res.railRide.blockId)
    if (rider) {
      rider.x = res.railRide.exitX
      rider.y = res.railRide.exitY
    }
    piston.extended = false
    return {retracted: true, railRide: res.railRide, blasts: []}
  }

  for (let i = 0; i < res.group.length; i++) {
    res.group[i].x -= d.dx
    res.group[i].y -= d.dy
  }
  piston.extended = false
  return {retracted: true, railRide: null, blasts: []}
}

function isPistonEnergized(state, piston) {
  for (let k = 0; k < ORTHO.length; k++) {
    const nb = getBlockAt(state, piston.x + ORTHO[k].dx, piston.y + ORTHO[k].dy)
    if (nb && nb.type === "power") {
      return true
    }
  }
  return false
}

function beginManualTap(state, gx, gy) {
  const b = getBlockAt(state, gx, gy)
  if (!b || b.type !== "piston" || b.electric || b.extended) {
    return {valid: false, nextState: state, events: {}}
  }

  const next = cloneState(state)
  const piston = findBlockById(next, b.id)
  const res = attemptPistonExtend(next, piston)

  return {
    valid: true,
    pistonId: piston.id,
    nextState: next,
    events: {
      extended: res.extended,
      blocked: res.blocked,
      railRide: res.railRide,
      blasts: res.blasts
    }
  }
}

function finishManualRetract(state, pistonId) {
  const next = cloneState(state)
  const piston = findBlockById(next, pistonId)
  if (!piston || !piston.extended) {
    return {nextState: next, events: {retracted: false, railRide: null, blasts: []}}
  }

  const res = attemptPistonRetract(next, piston)
  return {
    nextState: next,
    events: {
      retracted: res.retracted,
      railRide: res.railRide,
      blasts: res.blasts
    }
  }
}

function stepChainReaction(state) {
  const next = cloneState(state)

  // 1. Powered TNT explodes first
  const poweredTntIds = []
  for (let i = 0; i < next.blocks.length; i++) {
    const b = next.blocks[i]
    if (b.type === "tnt" && isPistonEnergized(next, b)) {
      poweredTntIds.push(b.id)
    }
  }
  if (poweredTntIds.length > 0) {
    const blasts = explodeTnts(next, poweredTntIds)
    return {
      changed: true,
      nextState: next,
      events: {railRide: null, blasts: blasts}
    }
  }

  // 2. Unpowered extended electric pistons retract first
  for (let i = 0; i < next.blocks.length; i++) {
    const b = next.blocks[i]
    if (b.type === "piston" && b.electric && b.extended && !isPistonEnergized(next, b)) {
      const res = attemptPistonRetract(next, b)
      if (res.retracted) {
        return {
          changed: true,
          nextState: next,
          events: {railRide: res.railRide, blasts: res.blasts}
        }
      }
    }
  }

  // 3. Energized unextended electric pistons extend
  for (let i = 0; i < next.blocks.length; i++) {
    const b = next.blocks[i]
    if (b.type === "piston" && b.electric && !b.extended && isPistonEnergized(next, b)) {
      const res = attemptPistonExtend(next, b)
      if (res.extended || res.blasts.length > 0) {
        return {
          changed: true,
          nextState: next,
          events: {railRide: res.railRide, blasts: res.blasts}
        }
      }
    }
  }

  return {
    changed: false,
    nextState: state,
    events: {railRide: null, blasts: []}
  }
}

function checkVictory(state) {
  const next = cloneState(state)
  let lightBlock = null
  for (let i = 0; i < next.blocks.length; i++) {
    if (next.blocks[i].type === "light") {
      lightBlock = next.blocks[i]
      break
    }
  }
  const won = Boolean(lightBlock && lightBlock.x === next.goal.x && lightBlock.y === next.goal.y)
  next.lit = won
  next.won = won
  return next
}

function getStateKey(state) {
  if (!state || !state.blocks) return ""
  const parts = []
  for (let i = 0; i < state.blocks.length; i++) {
    const b = state.blocks[i]
    parts.push(b.id + ":" + b.x + "," + b.y + "," + (b.extended ? 1 : 0))
  }
  parts.sort()
  return parts.join("|")
}

function hasLightBlock(state) {
  if (!state || !state.blocks) return false
  for (let i = 0; i < state.blocks.length; i++) {
    if (state.blocks[i].type === "light") {
      return true
    }
  }
  return false
}

function settleStateSync(state, pendingManualPistonId) {
  let cur = cloneState(state)
  if (pendingManualPistonId) {
    cur = finishManualRetract(cur, pendingManualPistonId).nextState
  }
  const seen = {}
  seen[getStateKey(cur)] = true
  let loopDetected = false
  for (let i = 0; i < 32; i++) {
    const step = stepChainReaction(cur)
    if (!step.changed) break
    cur = step.nextState
    const key = getStateKey(cur)
    if (seen[key]) {
      loopDetected = true
      break
    }
    seen[key] = true
  }
  cur = checkVictory(cur)
  return {state: cur, loopDetected: loopDetected}
}

function initAutoChainSync(levelDef) {
  return settleStateSync(createLevelState(levelDef), null).state
}

function applyTapSync(state, gx, gy) {
  const tap = beginManualTap(state, gx, gy)
  if (!tap.valid) {
    return {valid: false, nextState: state, loopDetected: false}
  }
  const settled = settleStateSync(tap.nextState, tap.events.extended ? tap.pistonId : null)
  return {valid: true, nextState: settled.state, loopDetected: settled.loopDetected}
}

function getRailTileSpecs(state) {
  const out = []
  for (let i = 0; i < state.rails.length; i++) {
    const r = state.rails[i]
    for (let j = 0; j < r.tiles.length; j++) {
      const t = r.tiles[j]
      out.push({
        key: t.key,
        x: t.x,
        y: t.y,
        src: "/common/pight/sprites/rail_" + t.kind + ".png"
      })
    }
  }
  return out
}

function getSpriteForBlock(block, lit) {
  if (block.type === "light") {
    return lit ? "/common/pight/sprites/light_on.png" : "/common/pight/sprites/light_off.png"
  }
  if (block.type === "white") return "/common/pight/sprites/white_block.png"
  if (block.type === "green") return "/common/pight/sprites/green_block.png"
  if (block.type === "hazard") return "/common/pight/sprites/hazard_block.png"
  if (block.type === "power") return "/common/pight/sprites/power_block.png"
  if (block.type === "tnt") return "/common/pight/sprites/tnt_block.png"
  if (block.type === "piston") {
    const d = block.dir
    if (!block.extended) {
      const prefix = block.electric ? "episton_" : "piston_"
      const kind = block.sticky ? "s_" : "n_"
      return "/common/pight/sprites/" + prefix + kind + d + ".png"
    }
    const basePrefix = block.electric ? "base_e_" : "base_m_"
    return "/common/pight/sprites/" + basePrefix + d + ".png"
  }
  return "/common/pight/sprites/white_block.png"
}

function getPistonHeadSprite(block) {
  const kind = block.sticky ? "s_" : "n_"
  return "/common/pight/sprites/head_" + kind + block.dir + ".png"
}

export {
  DIRS,
  createLevelState,
  cloneState,
  getOccupiedCells,
  getBlockAt,
  beginManualTap,
  finishManualRetract,
  stepChainReaction,
  checkVictory,
  getStateKey,
  hasLightBlock,
  settleStateSync,
  initAutoChainSync,
  applyTapSync,
  getRailTileSpecs,
  getSpriteForBlock,
  getPistonHeadSprite
}
