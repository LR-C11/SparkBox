const STORAGE_KEY_LEVEL = "pight_current_level"
const STORAGE_KEY_CLEARED = "pight_cleared_levels"

function normalizeTotal(totalLevels) {
  const n = parseInt(totalLevels, 10)
  return !isNaN(n) && n >= 1 ? n : 1
}

function parseClearedMap(rawValue, totalLevels) {
  const total = normalizeTotal(totalLevels)
  const map = {}
  if (!rawValue) return map

  let list = rawValue
  if (typeof rawValue === "string") {
    try {
      list = JSON.parse(rawValue)
    } catch (e) {
      return map
    }
  }

  if (!Array.isArray(list)) return map

  for (let i = 0; i < list.length; i++) {
    const n = parseInt(list[i], 10)
    if (!isNaN(n) && n >= 1 && n <= total) {
      map[n] = true
    }
  }
  return map
}

function getSequentialUnlocked(clearedMap, totalLevels) {
  const total = normalizeTotal(totalLevels)
  let unlocked = 1
  for (let lvl = 1; lvl < total; lvl++) {
    if (clearedMap && clearedMap[lvl]) {
      unlocked = lvl + 1
    } else {
      break
    }
  }
  return Math.min(total, unlocked)
}

function isLevelUnlocked(levelNum, clearedMap, totalLevels) {
  const total = normalizeTotal(totalLevels)
  const num = parseInt(levelNum, 10)
  if (isNaN(num) || num < 1 || num > total) return false
  if (num === 1) return true
  if (clearedMap && clearedMap[num]) return true
  return num <= getSequentialUnlocked(clearedMap, total)
}

function resolveResumeLevel(savedLevel, clearedMap, totalLevels) {
  const total = normalizeTotal(totalLevels)
  const parsed = parseInt(savedLevel, 10)
  if (!isNaN(parsed) && parsed >= 1 && parsed <= total) {
    if (isLevelUnlocked(parsed, clearedMap, total)) {
      return parsed
    }
  }
  return getSequentialUnlocked(clearedMap, total)
}

function countClearedLevels(clearedMap, totalLevels) {
  const total = normalizeTotal(totalLevels)
  let count = 0
  for (let lvl = 1; lvl <= total; lvl++) {
    if (clearedMap && clearedMap[lvl]) {
      count += 1
    }
  }
  return count
}

function countUnlockedLevels(clearedMap, totalLevels) {
  const total = normalizeTotal(totalLevels)
  let count = 0
  for (let lvl = 1; lvl <= total; lvl++) {
    if (isLevelUnlocked(lvl, clearedMap, total)) {
      count += 1
    }
  }
  return count
}

export {
  STORAGE_KEY_LEVEL,
  STORAGE_KEY_CLEARED,
  parseClearedMap,
  getSequentialUnlocked,
  isLevelUnlocked,
  resolveResumeLevel,
  countClearedLevels,
  countUnlockedLevels
}
