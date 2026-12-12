// ==================== 1. Waste Sorting (240+ items) ====================
export const WASTE_CATEGORIES = [
  {id: "recyclable", name: "可回收物", color: "#0d6eff", tip: "清洁干燥，压扁投放"},
  {id: "hazardous", name: "有害垃圾", color: "#fe2626", tip: "轻放密封，切勿破损"},
  {id: "kitchen", name: "厨余垃圾", color: "#19ce79", tip: "沥干水分，去除包装"},
  {id: "other", name: "其他垃圾", color: "#8e8e93", tip: "沥干后投至灰色垃圾桶"}
]

const WASTE_PACK = {
  recyclable:
    "报纸,书本,纸箱,快递盒,A4纸,打印纸,牛奶盒,纸袋,信封,杂志,笔记本,塑料瓶,矿泉水瓶,饮料瓶,洗发水瓶,沐浴露瓶,食用油桶,塑料盒,保鲜盒,塑料桶,塑料玩具,泡沫箱,亚克力板,易拉罐,啤酒罐,铝罐,铁罐,罐头盒,铁锅,不锈钢杯,铝合金,铜线,铁钉,剪刀,衣架,金属拉链,玻璃瓶,酒瓶,酱油瓶,香水瓶,玻璃杯,平板玻璃,镜子,旧衣服,T恤,牛仔裤,羽绒服,棉被,毛毯,床单,窗帘,毛巾,围巾,旧鞋子,皮包,背包,毛绒玩具,手机,旧电脑,充电线,数据线,耳机,键盘,鼠标,路由器,吹风机,电水壶,旧手表,手环表带,光盘,磁带",
  hazardous:
    "充电电池,锂电池,纽扣电池,镍镉电池,铅酸电池,蓄电池,电瓶,移动电源,充电宝,荧光灯管,节能灯,LED灯管,水银温度计,血压计,过期药品,感冒药,退烧药,消炎药,维生素片,药膏,眼药水,针筒,农药瓶,杀虫剂,蚊香液瓶,蟑螂药,老鼠药,油漆桶,涂料桶,稀释剂,胶水,502胶水,指甲油,卸甲水,染发剂,发胶罐,打火机,煤气罐,废机油,打印墨盒,硒鼓,碳粉盒,相片底片,X光片,消毒液瓶,84消毒液,漂白剂,强酸清洁剂,洁厕灵瓶,温度计,汞电池,蓄光牌",
  kitchen:
    "剩饭,剩菜,米饭,面条,馒头,面包,蛋糕,饼干,饺子,包子,青菜,白菜,菠菜,西兰花,土豆皮,胡萝卜皮,洋葱,大蒜,生姜,葱叶,西红柿,黄瓜,玉米芯,毛豆壳,花生壳,瓜子壳,核桃仁,苹果核,香蕉皮,橘子皮,橙子皮,西瓜皮,葡萄皮,梨核,桃核,芒果核,草莓蒂,火龙果皮,柚子皮,柠檬片,鸡蛋壳,鸭蛋壳,鱼骨,鱼内脏,虾壳,蟹壳,鸡骨头,鸭骨头,排骨小骨,肉皮,肥肉,火腿肠,茶叶渣,咖啡渣,中药渣,豆渣,豆腐,豆芽,蘑菇,木耳,海带,紫菜,枯萎鲜花,盆栽落叶,宠物饲料,猫粮,狗粮,坚果仁",
  other:
    "无汞干电池,5号干电池,7号干电池,纸巾,餐巾纸,卫生纸,湿巾,厨房用纸,一次性纸杯,外卖盒,受污染纸箱,快递塑料袋,保鲜膜,外卖塑料袋,胶带,透明胶带,泡泡纸,烟蒂,烟头,烟灰,打火机壳,大骨头,猪大骨,牛大骨,榴莲壳,椰子壳,贝壳,生蚝壳,蛤蜊壳,花甲壳,玉米衣,粽叶,甘蔗渣,茶叶包,干燥剂,暖宝宝,退热贴,创可贴,口罩,一次性手套,棉签,化妆棉,牙刷,牙膏皮,梳子,剃须刀片,尿不湿,纸尿裤,卫生巾,宠物粪便,猫砂,灰尘,头发,指甲,橡皮擦,圆珠笔,中性笔,修正带,胶棒,陶瓷碗,碎陶瓷,瓦片,花盆,砖块,海绵,百洁布,抹布,雨伞,胶鞋,眼镜,隐形眼镜"
}

let wasteCache = null

export function getAllWasteItems() {
  if (wasteCache) return wasteCache
  const list = []
  for (let c = 0; c < WASTE_CATEGORIES.length; c++) {
    const cat = WASTE_CATEGORIES[c]
    const names = WASTE_PACK[cat.id].split(",")
    for (let i = 0; i < names.length; i++) {
      if (names[i]) {
        list.push({name: names[i], catId: cat.id, catName: cat.name, color: cat.color, tip: cat.tip})
      }
    }
  }
  wasteCache = list
  return list
}

export function searchWasteItems(keyword, catFilter) {
  const all = getAllWasteItems()
  const q = String(keyword || "").trim().toLowerCase()
  const res = []
  for (let i = 0; i < all.length; i++) {
    const item = all[i]
    if (catFilter && catFilter !== "all" && item.catId !== catFilter) continue
    if (!q || item.name.toLowerCase().indexOf(q) >= 0 || item.catName.indexOf(q) >= 0) {
      res.push(item)
    }
  }
  return res
}
