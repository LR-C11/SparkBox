// imaball 物品配置文件
// 每个物品包含：id, name, type (item/skill/sellable), rarity, value, effect, description

export const ITEMS_CONFIG = {
  white: [
    // 道具类
    { id: "small_hp_potion", name: "小血瓶", type: "item", rarity: "white", value: 40, effect: "heal_20", description: "恢复20血量" },
    { id: "ammo_pack", name: "弹药包", type: "item", rarity: "white", value: 50, effect: "add_ammo_40", description: "增加40个子弹" },

    // 技能类
    { id: "drink", name: "饮料", type: "skill", rarity: "white", value: 50, effect: "speed_boost_20_5s", description: "移动速度提升20%，持续5秒" },

    // 变卖物
    { id: "waste_paper", name: "废纸", type: "sellable", rarity: "white", value: 12, effect: "none", description: "可以变卖的物品" },
    { id: "empty_bottle", name: "空瓶", type: "sellable", rarity: "white", value: 15, effect: "none", description: "可以变卖的物品" },
    { id: "old_newspaper", name: "旧报纸", type: "sellable", rarity: "white", value: 18, effect: "none", description: "可以变卖的物品" },
    { id: "toilet_paper", name: "卫生纸", type: "sellable", rarity: "white", value: 22, effect: "none", description: "可以变卖的物品" },
    { id: "flashlight", name: "手电", type: "sellable", rarity: "white", value: 30, effect: "none", description: "可以变卖的物品" }
  ],

  blue: [
    // 道具类
    { id: "medium_hp_potion", name: "中血瓶", type: "item", rarity: "blue", value: 85, effect: "heal_40", description: "恢复40血量" },
    { id: "large_ammo_pack", name: "大弹药包", type: "item", rarity: "blue", value: 100, effect: "add_ammo_80", description: "增加80个子弹" },

    // 技能类
    { id: "firepower", name: "火力", type: "skill", rarity: "blue", value: 100, effect: "damage_boost_20_10s", description: "10秒内，子弹攻击力增加20%" },
    { id: "grenade", name: "手雷", type: "skill", rarity: "blue", value: 90, effect: "enemy_damage_10p", description: "敌人立即损失10%生命" },

    // 变卖物
    { id: "mouse", name: "鼠标", type: "sellable", rarity: "blue", value: 45, effect: "none", description: "可以变卖的物品" },
    { id: "charger", name: "充电器", type: "sellable", rarity: "blue", value: 55, effect: "none", description: "可以变卖的物品" },
    { id: "keyboard", name: "键盘", type: "sellable", rarity: "blue", value: 65, effect: "none", description: "可以变卖的物品" },
    { id: "headphone", name: "耳机", type: "sellable", rarity: "blue", value: 80, effect: "none", description: "可以变卖的物品" },
    { id: "watch", name: "手表", type: "sellable", rarity: "blue", value: 95, effect: "none", description: "可以变卖的物品" }
  ],

  purple: [
    // 道具类
    { id: "large_hp_potion", name: "大血瓶", type: "item", rarity: "purple", value: 150, effect: "heal_70", description: "恢复70血量" },
    { id: "bomb", name: "炸弹", type: "item", rarity: "purple", value: 320, effect: "remove_one_enemy", description: "场上直接减少一位敌人" },

    // 技能类
    { id: "invincible", name: "无敌", type: "skill", rarity: "purple", value: 200, effect: "invincible_10s", description: "10秒内不受伤害" },
    { id: "rebuild_shield", name: "开工", type: "skill", rarity: "purple", value: 180, effect: "rebuild_shield", description: "立即重建屏障，若已有，则将屏障血量回满" },

    // 变卖物
    { id: "speaker", name: "音箱", type: "sellable", rarity: "purple", value: 130, effect: "none", description: "可以变卖的物品" },
    { id: "camera", name: "相机", type: "sellable", rarity: "purple", value: 155, effect: "none", description: "可以变卖的物品" },
    { id: "tablet", name: "平板", type: "sellable", rarity: "purple", value: 185, effect: "none", description: "可以变卖的物品" },
    { id: "game_console", name: "游戏机", type: "sellable", rarity: "purple", value: 215, effect: "none", description: "可以变卖的物品" },
    { id: "drone", name: "无人机", type: "sellable", rarity: "purple", value: 250, effect: "none", description: "可以变卖的物品" }
  ],

  red: [
    // 道具类
    { id: "advanced_hp_potion", name: "高级血瓶", type: "item", rarity: "red", value: 350, effect: "heal_20p", description: "恢复20%血量" },
    { id: "flare_gun", name: "信号枪", type: "item", rarity: "red", value: 550, effect: "escape", description: "直接跳过本层进入下一层" },

    // 技能类
    { id: "liquid_nitrogen", name: "液氮", type: "skill", rarity: "red", value: 400, effect: "enemy_slow_20_10s", description: "10秒内，敌人速度下降20%" },
    { id: "rob", name: "抢劫", type: "skill", rarity: "red", value: 380, effect: "enemy_ammo_zero", description: "抢走敌人一半弹量（向下取整）补给自己" },

    // 变卖物
    { id: "phone", name: "手机", type: "sellable", rarity: "red", value: 380, effect: "none", description: "可以变卖的物品" },
    { id: "luxury_watch", name: "名表", type: "sellable", rarity: "red", value: 460, effect: "none", description: "可以变卖的物品" },
    { id: "gold_ring", name: "金戒指", type: "sellable", rarity: "red", value: 520, effect: "none", description: "可以变卖的物品" },
    { id: "jewelry", name: "珠宝", type: "sellable", rarity: "red", value: 600, effect: "none", description: "可以变卖的物品" },
    { id: "laptop", name: "笔记本", type: "sellable", rarity: "red", value: 680, effect: "none", description: "可以变卖的物品" }
  ],

  gold: [
    // 道具类
    { id: "advanced_hp_jar", name: "高级血罐", type: "item", rarity: "gold", value: 750, effect: "heal_50p", description: "恢复50%血量" },
    { id: "clear_wind", name: "清风", type: "item", rarity: "gold", value: 1200, effect: "clear_all_enemies_cost_90p", description: "场上所有敌人消失，但是自己扣除90%血量" },

    // 技能类
    { id: "talisman", name: "符纸", type: "skill", rarity: "gold", value: 800, effect: "enemy_freeze_10s", description: "敌人定住10秒" },
    { id: "big_shield", name: "大盾", type: "skill", rarity: "gold", value: 900, effect: "damage_reduction_90", description: "受攻击数值减少90%至战争结束" },

    // 变卖物
    { id: "gold_bar", name: "金条", type: "sellable", rarity: "gold", value: 900, effect: "none", description: "可以变卖的物品" },
    { id: "famous_painting", name: "名画", type: "sellable", rarity: "gold", value: 1050, effect: "none", description: "可以变卖的物品" },
    { id: "antique", name: "古董", type: "sellable", rarity: "gold", value: 1250, effect: "none", description: "可以变卖的物品" },
    { id: "diamond", name: "钻石", type: "sellable", rarity: "gold", value: 1600, effect: "none", description: "可以变卖的物品" },
    { id: "gold_statue", name: "金雕像", type: "sellable", rarity: "gold", value: 2000, effect: "none", description: "可以变卖的物品" }
  ]
}

export function generateTreasureItems(rarity, customCount) {
  const count = customCount !== undefined ? customCount : (1 + Math.floor(Math.random() * 5))
  const rarityPool = getRarityPool(rarity)
  const items = []
  for (let i = 0; i < count; i++) {
    const selectedRarity = rarityPool[Math.floor(Math.random() * rarityPool.length)]
    const itemsPool = ITEMS_CONFIG[selectedRarity] || ITEMS_CONFIG.white
    const randomIndex = Math.floor(Math.random() * itemsPool.length)
    items.push({ ...itemsPool[randomIndex] })
  }
  return items
}

function getRarityPool(rarity) {
  switch (rarity) {
    case "white":
      return ["white", "white", "white", "white", "white", "white"]
    case "blue":
      return ["blue", "blue", "blue", "blue", "white", "white"]
    case "purple":
      return ["purple", "purple", "purple", "purple", "blue", "white"]
    case "red":
      return ["red", "red", "red", "red", "purple", "blue"]
    case "gold":
      return ["gold", "gold", "gold", "gold", "red", "purple"]
    default:
      return ["white", "white", "white", "white", "white", "white"]
  }
}

const RARITY_ORDER = {
  gold: 5,
  red: 4,
  purple: 3,
  blue: 2,
  white: 1
}

export function sortItemsByRarity(items) {
  return items.sort((a, b) => {
    const rarityA = RARITY_ORDER[a.rarity] || 0
    const rarityB = RARITY_ORDER[b.rarity] || 0
    return rarityB - rarityA
  })
}
