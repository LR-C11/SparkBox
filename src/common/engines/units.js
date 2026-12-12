export {formatNumber} from "./expr.js"

// ============================================================
// 12-Category / 102-Unit Converter
// ============================================================
export const UNIT_CATEGORIES = [
  {
    id: "length",
    name: "长度",
    units: [
      {id: "km", name: "千米", sym: "km", k: 1000},
      {id: "m", name: "米", sym: "m", k: 1},
      {id: "dm", name: "分米", sym: "dm", k: 0.1},
      {id: "cm", name: "厘米", sym: "cm", k: 0.01},
      {id: "mm", name: "毫米", sym: "mm", k: 0.001},
      {id: "um", name: "微米", sym: "um", k: 1e-6},
      {id: "nm", name: "纳米", sym: "nm", k: 1e-9},
      {id: "mi", name: "英里", sym: "mi", k: 1609.344},
      {id: "nmi", name: "海里", sym: "nmi", k: 1852},
      {id: "yd", name: "码", sym: "yd", k: 0.9144},
      {id: "ft", name: "英尺", sym: "ft", k: 0.3048},
      {id: "in", name: "英寸", sym: "in", k: 0.0254},
      {id: "li", name: "市里", sym: "里", k: 500},
      {id: "chi", name: "市尺", sym: "尺", k: 1 / 3},
      {id: "cun", name: "市寸", sym: "寸", k: 1 / 30},
      {id: "ly", name: "光年", sym: "ly", k: 9.4607304725808e15}
    ]
  },
  {
    id: "mass",
    name: "重量",
    units: [
      {id: "t", name: "吨", sym: "t", k: 1000},
      {id: "kg", name: "千克", sym: "kg", k: 1},
      {id: "g", name: "克", sym: "g", k: 0.001},
      {id: "mg", name: "毫克", sym: "mg", k: 1e-6},
      {id: "ug", name: "微克", sym: "ug", k: 1e-9},
      {id: "jin", name: "市斤", sym: "斤", k: 0.5},
      {id: "liang", name: "两", sym: "两", k: 0.05},
      {id: "lb", name: "磅", sym: "lb", k: 0.45359237},
      {id: "oz", name: "盎司", sym: "oz", k: 0.028349523},
      {id: "st", name: "英石", sym: "st", k: 6.35029318},
      {id: "ct", name: "克拉", sym: "ct", k: 0.0002}
    ]
  },
  {
    id: "temp",
    name: "温度",
    affine: true,
    units: [
      {id: "c", name: "摄氏度", sym: "°C"},
      {id: "f", name: "华氏度", sym: "°F"},
      {id: "k", name: "开尔文", sym: "K"},
      {id: "r", name: "兰氏度", sym: "°R"}
    ]
  },
  {
    id: "area",
    name: "面积",
    units: [
      {id: "km2", name: "平方千米", sym: "km2", k: 1e6},
      {id: "ha", name: "公顷", sym: "ha", k: 1e4},
      {id: "mu", name: "亩", sym: "亩", k: 666.6666667},
      {id: "m2", name: "平方米", sym: "m2", k: 1},
      {id: "dm2", name: "平方分米", sym: "dm2", k: 0.01},
      {id: "cm2", name: "平方厘米", sym: "cm2", k: 1e-4},
      {id: "mm2", name: "平方毫米", sym: "mm2", k: 1e-6},
      {id: "acre", name: "英亩", sym: "ac", k: 4046.8564224},
      {id: "ft2", name: "平方英尺", sym: "ft2", k: 0.09290304},
      {id: "in2", name: "平方英寸", sym: "in2", k: 0.00064516}
    ]
  },
  {
    id: "volume",
    name: "体积",
    units: [
      {id: "m3", name: "立方米", sym: "m3", k: 1000},
      {id: "l", name: "升", sym: "L", k: 1},
      {id: "dl", name: "分升", sym: "dL", k: 0.1},
      {id: "ml", name: "毫升", sym: "mL", k: 0.001},
      {id: "cm3", name: "立方厘米", sym: "cm3", k: 0.001},
      {id: "gal", name: "美制加仑", sym: "gal", k: 3.785411784},
      {id: "ukgal", name: "英制加仑", sym: "UKgal", k: 4.54609},
      {id: "floz", name: "液盎司", sym: "fl oz", k: 0.0295735296},
      {id: "cup", name: "标准杯", sym: "cup", k: 0.2365882365}
    ]
  },
  {
    id: "speed",
    name: "速度",
    units: [
      {id: "ms", name: "米/秒", sym: "m/s", k: 1},
      {id: "kmh", name: "千米/时", sym: "km/h", k: 1 / 3.6},
      {id: "mph", name: "英里/时", sym: "mph", k: 0.44704},
      {id: "kn", name: "节", sym: "kn", k: 1852 / 3600},
      {id: "mach", name: "马赫", sym: "Ma", k: 340.29},
      {id: "c", name: "光速", sym: "c", k: 299792458}
    ]
  },
  {
    id: "time",
    name: "时间",
    units: [
      {id: "yr", name: "年(365天)", sym: "y", k: 31536000},
      {id: "wk", name: "周", sym: "wk", k: 604800},
      {id: "d", name: "天", sym: "d", k: 86400},
      {id: "h", name: "小时", sym: "h", k: 3600},
      {id: "min", name: "分钟", sym: "min", k: 60},
      {id: "s", name: "秒", sym: "s", k: 1},
      {id: "ms", name: "毫秒", sym: "ms", k: 0.001},
      {id: "us", name: "微秒", sym: "us", k: 1e-6},
      {id: "ns", name: "纳秒", sym: "ns", k: 1e-9}
    ]
  },
  {
    id: "data",
    name: "存储",
    units: [
      {id: "bit", name: "比特", sym: "b", k: 0.125},
      {id: "B", name: "字节", sym: "B", k: 1},
      {id: "KB", name: "千字节", sym: "KB", k: 1024},
      {id: "MB", name: "兆字节", sym: "MB", k: 1048576},
      {id: "GB", name: "吉字节", sym: "GB", k: 1073741824},
      {id: "TB", name: "太字节", sym: "TB", k: 1099511627776},
      {id: "PB", name: "拍字节", sym: "PB", k: 1125899906842624},
      {id: "Kb", name: "千比特", sym: "Kb", k: 128},
      {id: "Mbps", name: "兆比特", sym: "Mb", k: 131072},
      {id: "Gb", name: "吉比特", sym: "Gb", k: 134217728}
    ]
  },
  {
    id: "pressure",
    name: "压力",
    units: [
      {id: "pa", name: "帕斯卡", sym: "Pa", k: 1},
      {id: "hpa", name: "百帕", sym: "hPa", k: 100},
      {id: "kpa", name: "千帕", sym: "kPa", k: 1000},
      {id: "mpa", name: "兆帕", sym: "MPa", k: 1e6},
      {id: "bar", name: "巴", sym: "bar", k: 1e5},
      {id: "atm", name: "标准大气压", sym: "atm", k: 101325},
      {id: "mmhg", name: "毫米汞柱", sym: "mmHg", k: 133.3223874},
      {id: "psi", name: "磅/平方寸", sym: "psi", k: 6894.757293}
    ]
  },
  {
    id: "energy",
    name: "能量",
    units: [
      {id: "j", name: "焦耳", sym: "J", k: 1},
      {id: "kj", name: "千焦", sym: "kJ", k: 1000},
      {id: "cal", name: "卡路里", sym: "cal", k: 4.184},
      {id: "kcal", name: "大卡", sym: "kcal", k: 4184},
      {id: "wh", name: "瓦时", sym: "Wh", k: 3600},
      {id: "kwh", name: "度(千瓦时)", sym: "kWh", k: 3600000},
      {id: "ev", name: "电子伏特", sym: "eV", k: 1.602176634e-19},
      {id: "btu", name: "英热单位", sym: "BTU", k: 1055.05585}
    ]
  },
  {
    id: "power",
    name: "功率",
    units: [
      {id: "w", name: "瓦特", sym: "W", k: 1},
      {id: "kw", name: "千瓦", sym: "kW", k: 1000},
      {id: "mw", name: "兆瓦", sym: "MW", k: 1e6},
      {id: "hp", name: "公制马力", sym: "PS", k: 735.49875},
      {id: "bhp", name: "英制马力", sym: "hp", k: 745.699872},
      {id: "kcalh", name: "大卡/时", sym: "kcal/h", k: 1.162222}
    ]
  },
  {
    id: "angle",
    name: "角度",
    units: [
      {id: "deg", name: "度", sym: "°", k: 1},
      {id: "rad", name: "弧度", sym: "rad", k: 180 / Math.PI},
      {id: "grad", name: "百分度", sym: "gon", k: 0.9},
      {id: "turn", name: "圈", sym: "turn", k: 360},
      {id: "min", name: "角分", sym: "'", k: 1 / 60},
      {id: "sec", name: "角秒", sym: '"', k: 1 / 3600}
    ]
  }
]

export function convertUnit(categoryId, fromUnitId, toUnitId, value) {
  const num = Number(value)
  if (isNaN(num)) return 0
  let cat = null
  for (let i = 0; i < UNIT_CATEGORIES.length; i++) {
    if (UNIT_CATEGORIES[i].id === categoryId) {
      cat = UNIT_CATEGORIES[i]
      break
    }
  }
  if (!cat) return num
  if (cat.affine && cat.id === "temp") {
    let c = num
    if (fromUnitId === "f") c = (num - 32) * (5 / 9)
    else if (fromUnitId === "k") c = num - 273.15
    else if (fromUnitId === "r") c = (num - 491.67) * (5 / 9)

    if (toUnitId === "c") return c
    if (toUnitId === "f") return c * (9 / 5) + 32
    if (toUnitId === "k") return c + 273.15
    if (toUnitId === "r") return (c + 273.15) * (9 / 5)
    return c
  }

  let fromU = null
  let toU = null
  for (let i = 0; i < cat.units.length; i++) {
    if (cat.units[i].id === fromUnitId) fromU = cat.units[i]
    if (cat.units[i].id === toUnitId) toU = cat.units[i]
  }
  if (!fromU || !toU) return num
  return (num * fromU.k) / toU.k
}
