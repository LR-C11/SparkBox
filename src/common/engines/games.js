/**
 * Games & Speedcubing Pure-JS Engines:
 *  - WCA-style 3x3 Rubik's Cube Scramble & Ao5/Ao12
 *  - Schulte Grid Generator (3x3 / 4x4 / 5x5)
 *  - Classic 2048 Engine
 */

// ==================== 1. Rubik's Cube WCA Scramble ====================
const FACES = ["R", "L", "U", "D", "F", "B"]
const AXIS = {R: 0, L: 0, U: 1, D: 1, F: 2, B: 2}
const MODS = ["", "'", "2"]

export function generateCubeScramble(len) {
  const count = len || 20
  const moves = []
  let prevFace = ""
  let prev2Face = ""
  while (moves.length < count) {
    const face = FACES[Math.floor(Math.random() * FACES.length)]
    if (face === prevFace) continue
    // Prevent redundant opposite-axis triple (e.g., R L R)
    if (prev2Face && AXIS[face] === AXIS[prevFace] && AXIS[face] === AXIS[prev2Face]) continue
    const mod = MODS[Math.floor(Math.random() * MODS.length)]
    moves.push(face + mod)
    prev2Face = prevFace
    prevFace = face
  }
  return moves.join(" ")
}

export function calcCubeAverage(timesMs, n) {
  if (!Array.isArray(timesMs) || timesMs.length < n) return null
  const recent = timesMs.slice(0, n).sort((a, b) => a - b)
  // WCA trimmed mean drops fastest 1 and slowest 1
  const trimmed = recent.slice(1, recent.length - 1)
  let sum = 0
  for (let i = 0; i < trimmed.length; i++) sum += trimmed[i]
  return Math.round(sum / trimmed.length)
}

export function formatMsTime(ms) {
  const safe = Math.max(0, Math.round(ms || 0))
  const mins = Math.floor(safe / 60000)
  const secs = Math.floor((safe % 60000) / 1000)
  const centis = Math.floor((safe % 1000) / 10)
  const cStr = centis < 10 ? "0" + centis : "" + centis
  if (mins > 0) {
    const sStr = secs < 10 ? "0" + secs : "" + secs
    return `${mins}:${sStr}.${cStr}`
  }
  return `${secs}.${cStr}`
}

// ==================== 2. Schulte Grid ====================
export function createSchulteGrid(size) {
  const n = size || 4
  const total = n * n
  const arr = []
  for (let i = 1; i <= total; i++) arr.push(i)
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1))
    const t = arr[i]
    arr[i] = arr[j]
    arr[j] = t
  }
  return arr
}

// ==================== 3. Classic 2048 Engine ====================
export function create2048Board() {
  const b = new Array(16).fill(0)
  spawn2048Tile(b)
  spawn2048Tile(b)
  return b
}

export function spawn2048Tile(board) {
  const empty = []
  for (let i = 0; i < 16; i++) {
    if (board[i] === 0) empty.push(i)
  }
  if (empty.length === 0) return false
  const idx = empty[Math.floor(Math.random() * empty.length)]
  board[idx] = Math.random() < 0.9 ? 2 : 4
  return true
}

function slideLine(line) {
  const nonZero = []
  for (let i = 0; i < 4; i++) {
    if (line[i] !== 0) nonZero.push(line[i])
  }
  const merged = []
  let gained = 0
  let i = 0
  while (i < nonZero.length) {
    if (i + 1 < nonZero.length && nonZero[i] === nonZero[i + 1]) {
      const val = nonZero[i] * 2
      merged.push(val)
      gained += val
      i += 2
    } else {
      merged.push(nonZero[i])
      i++
    }
  }
  while (merged.length < 4) merged.push(0)
  return {line: merged, gained}
}

export function move2048Board(board, dir) {
  const next = board.slice()
  let scoreDelta = 0
  let moved = false

  for (let idx = 0; idx < 4; idx++) {
    const line = []
    for (let k = 0; k < 4; k++) {
      let pos = 0
      if (dir === "left") pos = idx * 4 + k
      else if (dir === "right") pos = idx * 4 + (3 - k)
      else if (dir === "up") pos = k * 4 + idx
      else pos = (3 - k) * 4 + idx
      line.push(next[pos])
    }
    const res = slideLine(line)
    scoreDelta += res.gained
    for (let k = 0; k < 4; k++) {
      let pos = 0
      if (dir === "left") pos = idx * 4 + k
      else if (dir === "right") pos = idx * 4 + (3 - k)
      else if (dir === "up") pos = k * 4 + idx
      else pos = (3 - k) * 4 + idx
      if (next[pos] !== res.line[k]) moved = true
      next[pos] = res.line[k]
    }
  }

  if (moved) {
    spawn2048Tile(next)
  }

  return {
    board: next,
    moved,
    scoreDelta,
    over: !can2048Move(next)
  }
}

export function can2048Move(board) {
  for (let i = 0; i < 16; i++) {
    if (board[i] === 0) return true
    const r = Math.floor(i / 4)
    const c = i % 4
    if (c < 3 && board[i] === board[i + 1]) return true
    if (r < 3 && board[i] === board[i + 4]) return true
  }
  return false
}
