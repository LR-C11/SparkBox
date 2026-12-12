// ==================== 2. Global Timezones (63 Cities + Real Automatic DST) ====================
// [city, region, stdOffsetMinutes, dstRule]
// dstRule: "" (none) | "US" (NA 2nd Sun Mar -> 1st Sun Nov) | "EU" (Last Sun Mar -> Last Sun Oct UTC 01:00)
//        | "AU" (1st Sun Oct -> 1st Sun Apr) | "NZ" (Last Sun Sep -> 1st Sun Apr) | "CL" (1st Sun Sep -> 1st Sun Apr)
export const WORLD_CITIES = [
  ["北京 / 上海", "中国", 480, ""], ["香港 / 台北", "中国", 480, ""], ["新加坡", "亚洲", 480, ""],
  ["东京", "日本", 540, ""], ["首尔", "韩国", 540, ""], ["大阪", "日本", 540, ""],
  ["曼谷", "泰国", 420, ""], ["雅加达", "印尼", 420, ""], ["河内", "越南", 420, ""],
  ["吉隆坡", "马来西亚", 480, ""], ["马尼拉", "菲律宾", 480, ""], ["仰光", "缅甸", 390, ""],
  ["新德里", "印度", 330, ""], ["孟买", "印度", 330, ""], ["加德满都", "尼泊尔", 345, ""],
  ["达卡", "孟加拉", 360, ""], ["伊斯兰堡", "巴基斯坦", 300, ""], ["阿拉木图", "哈萨克", 300, ""],
  ["迪拜", "阿联酋", 240, ""], ["阿布扎比", "阿联酋", 240, ""], ["利雅得", "沙特", 180, ""],
  ["伊斯坦布尔", "土耳其", 180, ""], ["莫斯科", "俄罗斯", 180, ""], ["多哈", "卡塔尔", 180, ""],
  ["德黑兰", "伊朗", 210, ""], ["开罗", "埃及", 120, ""], ["约翰内斯堡", "南非", 120, ""],
  ["雅典", "希腊", 120, "EU"], ["赫尔辛基", "芬兰", 120, "EU"], ["耶路撒冷", "中东", 120, ""],
  ["巴黎", "法国", 60, "EU"], ["柏林", "德国", 60, "EU"], ["罗马", "意大利", 60, "EU"],
  ["马德里", "西班牙", 60, "EU"], ["阿姆斯特丹", "荷兰", 60, "EU"], ["苏黎世", "瑞士", 60, "EU"],
  ["维也纳", "奥地利", 60, "EU"], ["斯德哥尔摩", "瑞典", 60, "EU"], ["布拉格", "捷克", 60, "EU"],
  ["伦敦", "英国", 0, "EU"], ["都柏林", "爱尔兰", 0, "EU"], ["里斯本", "葡萄牙", 0, "EU"],
  ["雷克雅未克", "冰岛", 0, ""], ["圣保罗", "巴西", -180, ""], ["布宜诺斯艾利斯", "阿根廷", -180, ""],
  ["圣地亚哥", "智利", -240, "CL"], ["纽约", "美国东部", -300, "US"], ["华盛顿", "美国东部", -300, "US"],
  ["多伦多", "加拿大", -300, "US"], ["波士顿", "美国东部", -300, "US"], ["芝加哥", "美国中部", -360, "US"],
  ["墨西哥城", "墨西哥", -360, ""], ["丹佛", "美国山地", -420, "US"], ["洛杉矶", "美国西部", -480, "US"],
  ["旧金山", "美国西部", -480, "US"], ["西雅图", "美国西部", -480, "US"], ["温哥华", "加拿大", -480, "US"],
  ["安克雷奇", "阿拉斯加", -540, "US"], ["檀香山", "夏威夷", -600, ""], ["悉尼", "澳大利亚", 600, "AU"],
  ["墨尔本", "澳大利亚", 600, "AU"], ["布里斯班", "澳大利亚", 600, ""], ["奥克兰", "新西兰", 720, "NZ"]
]

function nthSundayUtcMs(year, month1, n, utcHour) {
  const firstDow = new Date(Date.UTC(year, month1 - 1, 1)).getUTCDay()
  const firstSunDay = 1 + ((7 - firstDow) % 7)
  const day = firstSunDay + (n - 1) * 7
  return Date.UTC(year, month1 - 1, day, utcHour, 0, 0)
}

function lastSundayUtcMs(year, month1, utcHour) {
  const lastDate = new Date(Date.UTC(year, month1, 0))
  const day = lastDate.getUTCDate() - lastDate.getUTCDay()
  return Date.UTC(year, month1 - 1, day, utcHour, 0, 0)
}

export function getDstOffsetMinutes(dstRule, stdOffsetMinutes, utcMs) {
  if (!dstRule) return 0
  const y = new Date(utcMs).getUTCFullYear()
  if (dstRule === "EU") {
    const start = lastSundayUtcMs(y, 3, 1)
    const end = lastSundayUtcMs(y, 10, 1)
    return utcMs >= start && utcMs < end ? 60 : 0
  }
  if (dstRule === "US") {
    // 2nd Sunday March 02:00 standard time -> 1st Sunday Nov 02:00 daylight time
    const start = nthSundayUtcMs(y, 3, 2, 2) - stdOffsetMinutes * 60000
    const end = nthSundayUtcMs(y, 11, 1, 2) - (stdOffsetMinutes + 60) * 60000
    return utcMs >= start && utcMs < end ? 60 : 0
  }
  if (dstRule === "AU") {
    // Southern hemisphere: 1st Sunday Oct -> 1st Sunday Apr
    const endApr = nthSundayUtcMs(y, 4, 1, 3) - (stdOffsetMinutes + 60) * 60000
    const startOct = nthSundayUtcMs(y, 10, 1, 2) - stdOffsetMinutes * 60000
    return utcMs < endApr || utcMs >= startOct ? 60 : 0
  }
  if (dstRule === "NZ") {
    const endApr = nthSundayUtcMs(y, 4, 1, 3) - (stdOffsetMinutes + 60) * 60000
    const startSep = lastSundayUtcMs(y, 9, 2) - stdOffsetMinutes * 60000
    return utcMs < endApr || utcMs >= startSep ? 60 : 0
  }
  if (dstRule === "CL") {
    const endApr = nthSundayUtcMs(y, 4, 1, 0) - (stdOffsetMinutes + 60) * 60000
    const startSep = nthSundayUtcMs(y, 9, 1, 0) - stdOffsetMinutes * 60000
    return utcMs < endApr || utcMs >= startSep ? 60 : 0
  }
  return 0
}

export function formatCityTime(offsetMinutes, baseMs, extraMinutes, dstRule) {
  const utcMs = (baseMs || Date.now()) + (extraMinutes || 0) * 60000
  const dstAdd = getDstOffsetMinutes(dstRule, offsetMinutes, utcMs)
  const effectiveOffset = offsetMinutes + dstAdd
  const cityDate = new Date(utcMs + effectiveOffset * 60000)
  const hh = cityDate.getUTCHours()
  const mm = cityDate.getUTCMinutes()
  const mo = cityDate.getUTCMonth() + 1
  const da = cityDate.getUTCDate()
  const sign = effectiveOffset >= 0 ? "+" : "-"
  const absM = Math.abs(effectiveOffset)
  const oh = Math.floor(absM / 60)
  const om = absM % 60
  const tz = `UTC${sign}${oh}${om ? ":" + (om < 10 ? "0" + om : om) : ""}${dstAdd > 0 ? " 夏令时" : ""}`
  return {
    time: `${hh < 10 ? "0" + hh : hh}:${mm < 10 ? "0" + mm : mm}`,
    date: `${mo}/${da}`,
    tz,
    isDst: dstAdd > 0
  }
}
