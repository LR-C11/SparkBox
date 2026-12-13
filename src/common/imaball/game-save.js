import storage from "@system.storage"
import gameConfig from "./game-config.json"

const SAVE_KEY = "sb_imaball_save"
const META_KEY = "sb_imaball_data"
const SAVE_VERSION = 1

let fallbackState = null

export function createDefaultUpgrades() {
  return {
    player: { speed: 0, maxHealth: 0 },
    barrier: { regenSpeed: 0, rebuildTime: 0, maxHealth: 0 },
    bullet: { damage: 0, regenSpeed: 0, initialAmmo: 0 },
    inventory: { maxCapacity: 0 }
  }
}

export function normalizeUpgrades(raw) {
  const def = createDefaultUpgrades()
  if (!raw || typeof raw !== "object") return def
  if (raw.player && typeof raw.player === "object") {
    def.player.speed = Number(raw.player.speed) || 0
    def.player.maxHealth = Number(raw.player.maxHealth) || 0
  }
  if (raw.barrier && typeof raw.barrier === "object") {
    def.barrier.regenSpeed = Number(raw.barrier.regenSpeed) || 0
    def.barrier.rebuildTime = Number(raw.barrier.rebuildTime) || 0
    def.barrier.maxHealth = Number(raw.barrier.maxHealth) || 0
  }
  if (raw.bullet && typeof raw.bullet === "object") {
    def.bullet.damage = Number(raw.bullet.damage) || 0
    def.bullet.regenSpeed = Number(raw.bullet.regenSpeed) || 0
    def.bullet.initialAmmo = Number(raw.bullet.initialAmmo) || 0
  }
  if (raw.inventory && typeof raw.inventory === "object") {
    def.inventory.maxCapacity = Number(raw.inventory.maxCapacity) || 0
  }
  return def
}

export function createDefaultImaballData() {
  return {
    monsterLevel: null,
    monsterId: null,
    battleResult: null,
    defeatedMonsterId: null,
    savedBallX: null,
    savedBallY: null,
    remainingHp: null,
    monsters: null,
    treasures: null,
    floor: 1,
    playerHp: null,
    bulletAmmo: gameConfig.playerBase.initialAmmo,
    screenWidth: 336,
    screenHeight: 480,
    coins: 800,
    warehouse: { items: [], sellables: [] },
    equipmentBox: { items: [], sellables: [] },
    upgrades: createDefaultUpgrades(),
    inventory: { items: [], skills: [], sellables: [] },
    pendingItemEffects: [],
    battleSnapshot: null,
    activeEffects: {
      speedBoost: 0,
      damageBoost: 0,
      invincible: false,
      damageReduction: 0,
      enemySpeedDebuff: 0,
      enemyFrozen: false
    },
    openedTreasureId: null,
    defeatedMonsterX: null,
    defeatedMonsterY: null
  }
}

export function getImaballData(vm) {
  const appDef = vm && vm.$app && vm.$app.$def ? vm.$app.$def : null
  if (appDef) {
    if (!appDef.imaball || typeof appDef.imaball !== "object") {
      appDef.imaball = createDefaultImaballData()
    }
    appDef.imaball.upgrades = normalizeUpgrades(appDef.imaball.upgrades)
    return appDef.imaball
  }
  if (!fallbackState) {
    fallbackState = createDefaultImaballData()
  }
  return fallbackState
}

export function getPlayerMaxHp(dataApp) {
  const upg = normalizeUpgrades(dataApp && dataApp.upgrades)
  const r = gameConfig.upgradeRules.playerMaxHp
  return r.base + upg.player.maxHealth * r.perLevel
}

export function getBagCapacity(dataApp) {
  const upg = normalizeUpgrades(dataApp && dataApp.upgrades)
  const r = gameConfig.upgradeRules.bagCapacity
  return r.base + upg.inventory.maxCapacity * r.perLevel
}

export function saveImaballMeta(dataApp) {
  const payload = {
    coins: typeof dataApp.coins === "number" && !isNaN(dataApp.coins) ? dataApp.coins : 800,
    warehouse: {
      items: Array.isArray(dataApp.warehouse && dataApp.warehouse.items) ? dataApp.warehouse.items : [],
      sellables: Array.isArray(dataApp.warehouse && dataApp.warehouse.sellables) ? dataApp.warehouse.sellables : []
    },
    equipmentBox: {
      items: Array.isArray(dataApp.equipmentBox && dataApp.equipmentBox.items) ? dataApp.equipmentBox.items : [],
      sellables: Array.isArray(dataApp.equipmentBox && dataApp.equipmentBox.sellables) ? dataApp.equipmentBox.sellables : []
    },
    upgrades: normalizeUpgrades(dataApp.upgrades)
  }
  storage.set({
    key: META_KEY,
    value: JSON.stringify(payload),
    success() {},
    fail() {},
    complete() {}
  })
}

export function loadImaballMeta(dataApp, onLoaded) {
  storage.get({
    key: META_KEY,
    success(data) {
      if (typeof data === "string" && data.length > 0) {
        try {
          const parsed = JSON.parse(data)
          if (typeof parsed.coins === "number" && !isNaN(parsed.coins)) {
            dataApp.coins = parsed.coins
          }
          if (parsed.warehouse && typeof parsed.warehouse === "object") {
            dataApp.warehouse = {
              items: Array.isArray(parsed.warehouse.items) ? parsed.warehouse.items : [],
              sellables: Array.isArray(parsed.warehouse.sellables) ? parsed.warehouse.sellables : []
            }
          }
          if (parsed.equipmentBox && typeof parsed.equipmentBox === "object") {
            dataApp.equipmentBox = {
              items: Array.isArray(parsed.equipmentBox.items) ? parsed.equipmentBox.items : [],
              sellables: Array.isArray(parsed.equipmentBox.sellables) ? parsed.equipmentBox.sellables : []
            }
          }
          if (parsed.upgrades && typeof parsed.upgrades === "object") {
            dataApp.upgrades = normalizeUpgrades(parsed.upgrades)
          }
        } catch (e) {}
      }
      if (typeof onLoaded === "function") onLoaded(dataApp)
    },
    fail() {
      if (typeof onLoaded === "function") onLoaded(dataApp)
    },
    complete() {}
  })
}

export function buildSaveData(dataApp) {
  const inventory = dataApp.inventory || {}
  return {
    version: SAVE_VERSION,
    savedAt: Date.now(),
    floor: Number(dataApp.floor) || 1,
    playerHp: Number(dataApp.playerHp) || 0,
    bulletAmmo: Number(dataApp.bulletAmmo) || 0,
    ballX: dataApp.savedBallX === undefined ? null : dataApp.savedBallX,
    ballY: dataApp.savedBallY === undefined ? null : dataApp.savedBallY,
    monsters: Array.isArray(dataApp.monsters) ? dataApp.monsters : [],
    treasures: Array.isArray(dataApp.treasures) ? dataApp.treasures : [],
    inventory: {
      items: Array.isArray(inventory.items) ? inventory.items : [],
      skills: Array.isArray(inventory.skills) ? inventory.skills : [],
      sellables: Array.isArray(inventory.sellables) ? inventory.sellables : []
    }
  }
}

export function saveGame(dataApp) {
  return new Promise((resolve) => {
    const payload = buildSaveData(dataApp)
    storage.set({
      key: SAVE_KEY,
      value: JSON.stringify(payload),
      success() {
        resolve(true)
      },
      fail() {
        resolve(false)
      },
      complete() {}
    })
  })
}

export function loadGame() {
  return new Promise((resolve) => {
    storage.get({
      key: SAVE_KEY,
      success(data) {
        if (typeof data !== "string" || data.length === 0) {
          resolve(null)
          return
        }
        try {
          const save = JSON.parse(data)
          if (!save || typeof save !== "object" || !save.version) {
            resolve(null)
            return
          }
          resolve(save)
        } catch (e) {
          resolve(null)
        }
      },
      fail() {
        resolve(null)
      },
      complete() {}
    })
  })
}

export function applySaveToDataApp(dataApp, save) {
  const inv = save.inventory && typeof save.inventory === "object" ? save.inventory : {}
  dataApp.floor = Number(save.floor) || 1
  dataApp.playerHp = Number(save.playerHp) || 0
  dataApp.bulletAmmo = Number(save.bulletAmmo) || 0
  dataApp.savedBallX = save.ballX === undefined ? null : save.ballX
  dataApp.savedBallY = save.ballY === undefined ? null : save.ballY
  dataApp.monsters = Array.isArray(save.monsters) ? save.monsters : []
  dataApp.treasures = Array.isArray(save.treasures) ? save.treasures : []
  dataApp.inventory = {
    items: Array.isArray(inv.items) ? inv.items : [],
    skills: Array.isArray(inv.skills) ? inv.skills : [],
    sellables: Array.isArray(inv.sellables) ? inv.sellables : []
  }
}

export function clearGame() {
  return new Promise((resolve) => {
    storage.delete({
      key: SAVE_KEY,
      success() {
        resolve(true)
      },
      fail() {
        resolve(false)
      },
      complete() {}
    })
  })
}
