/**
 * SuperBox Companion — Real Live Network Feed Fetchers (Zero Mock/Fake Data)
 * Uses free, no-key UTF-8 JSON public APIs:
 *  - Weather: Open-Meteo Geocoding + Forecast API (open-meteo.com)
 *  - News:    Toutiao Live Hot Board (toutiao.com)
 *  - Stocks:  EastMoney Real-Time Quotes (push2.eastmoney.com)
 */

const WMO_DESC = {
  0: "晴朗",
  1: "大部晴朗",
  2: "多云",
  3: "阴天",
  45: "有雾",
  48: "冻雾",
  51: "小毛毛雨",
  53: "毛毛雨",
  55: "浓毛毛雨",
  61: "小雨",
  63: "中雨",
  65: "大雨",
  66: "冻雨",
  67: "强冻雨",
  71: "小雪",
  73: "中雪",
  75: "大雪",
  77: "雪粒",
  80: "阵雨",
  81: "中阵雨",
  82: "强阵雨",
  85: "阵雪",
  86: "强阵雪",
  95: "雷阵雨",
  96: "雷阵雨伴冰雹",
  99: "强雷暴冰雹"
}

export function wmoCodeToText(code) {
  return WMO_DESC[Number(code)] || "多云"
}

export function windSpeedToLevel(kmh) {
  const v = Number(kmh) || 0
  if (v < 1) return "静风 0级"
  if (v < 6) return "软风 1级"
  if (v < 12) return "微风 2级"
  if (v < 20) return "微风 3级"
  if (v < 29) return "和风 4级"
  if (v < 39) return "清风 5级"
  if (v < 50) return "强风 6级"
  return `大风 ${Math.round(v)}km/h`
}

/**
 * Convert user-friendly ticker (01810.HK, 000001.SH, 399001.SZ, AAPL, or raw secid 116.01810)
 * into EastMoney secid format.
 */
export function normalizeStockSecid(raw) {
  const s = String(raw || "").trim().toUpperCase()
  if (!s) return null
  if (s.endsWith(".HK")) return "116." + s.slice(0, -3).padStart(5, "0")
  if (s.endsWith(".SH")) return "1." + s.slice(0, -3)
  if (s.endsWith(".SZ")) return "0." + s.slice(0, -3)
  if (s.endsWith(".US")) return "105." + s.slice(0, -3)
  if (/^(0|1|105|106|107|116)\.[A-Z0-9]+$/.test(s)) return s
  if (/^6\d{5}$/.test(s)) return "1." + s
  if (/^[03]\d{5}$/.test(s)) return "0." + s
  if (/^\d{5}$/.test(s)) return "116." + s
  if (/^[A-Z]{1,6}$/.test(s)) return "105." + s
  return null
}

export async function defaultHttpGetJson(url) {
  // Support AstroBox SDK network.fetch if present, otherwise standard WASI/Web fetch
  if (typeof globalThis.AstroBox === "object" && globalThis.AstroBox && globalThis.AstroBox.network && typeof globalThis.AstroBox.network.fetch === "function") {
    const res = await globalThis.AstroBox.network.fetch(url, {
      method: "GET",
      headers: {"Accept": "application/json", "User-Agent": "SuperBox-Companion/1.0"}
    })
    if (res.status < 200 || res.status >= 300) {
      throw new Error(`HTTP ${res.status}`)
    }
    return JSON.parse(typeof res.body === "string" ? res.body : new TextDecoder().decode(res.body))
  }
  if (typeof globalThis.fetch === "function") {
    const res = await globalThis.fetch(url, {
      method: "GET",
      headers: {"Accept": "application/json", "User-Agent": "SuperBox-Companion/1.0"}
    })
    if (!res.ok) throw new Error(`HTTP ${res.status}`)
    return await res.json()
  }
  throw new Error("当前运行环境未提供 network.fetch 接口")
}

export function formatCnNumber(raw) {
  if (raw === undefined || raw === null || raw === "-") return "--"
  const v = Number(raw)
  if (isNaN(v) || v === 0) return "--"
  const av = Math.abs(v)
  if (av >= 1e12) return `${(v / 1e12).toFixed(2)}万亿`
  if (av >= 1e8) return `${(v / 1e8).toFixed(2)}亿`
  if (av >= 1e4) return `${(v / 1e4).toFixed(1)}万`
  return String(Math.round(v))
}

export function formatDateDayLabel(dateStr, index) {
  if (index === 0) return "今天"
  if (index === 1) return "明天"
  if (index === 2) return "后天"
  const m = String(dateStr || "").match(/^(\d{4})-(\d{2})-(\d{2})$/)
  if (!m) return String(dateStr || "").slice(5)
  const y = Number(m[1])
  const mo = Number(m[2])
  const d = Number(m[3])
  const t = [0, 3, 2, 5, 0, 3, 5, 1, 4, 6, 2, 4]
  const yy = mo < 3 ? y - 1 : y
  const wd = (yy + Math.floor(yy / 4) - Math.floor(yy / 100) + Math.floor(yy / 400) + t[mo - 1] + d) % 7
  const wk = ["周日", "周一", "周二", "周三", "周四", "周五", "周六"][wd]
  return `${mo}/${d} ${wk}`
}

export async function fetchLiveWeather(cityName, getJson = defaultHttpGetJson, days = 7) {
  const query = String(cityName || "北京").trim() || "北京"
  const forecastDays = Number(days) >= 10 ? 14 : 7
  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=1&language=zh&format=json`
  const geo = await getJson(geoUrl)
  const hit = geo && Array.isArray(geo.results) && geo.results[0]
  if (!hit) throw new Error(`未找到城市「${query}」`)

  const fcUrl =
    `https://api.open-meteo.com/v1/forecast?latitude=${hit.latitude}&longitude=${hit.longitude}` +
    "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,pressure_msl" +
    "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset,uv_index_max" +
    `&timezone=auto&forecast_days=${forecastDays}`
  const fc = await getJson(fcUrl)
  const cur = fc && fc.current
  const daily = fc && fc.daily
  if (!cur || !daily) throw new Error("天气接口返回为空")

  const forecast = []
  const n = Math.min(forecastDays, (daily.time || []).length)
  for (let i = 0; i < n; i++) {
    const dstr = String(daily.time[i])
    const sr = daily.sunrise && daily.sunrise[i] ? String(daily.sunrise[i]).slice(-5) : "--"
    const ss = daily.sunset && daily.sunset[i] ? String(daily.sunset[i]).slice(-5) : "--"
    const pop = daily.precipitation_probability_max && daily.precipitation_probability_max[i] !== undefined ? Math.round(Number(daily.precipitation_probability_max[i]) || 0) : 0
    const wmax = daily.wind_speed_10m_max && daily.wind_speed_10m_max[i] !== undefined ? Math.round(Number(daily.wind_speed_10m_max[i]) || 0) : 0
    const uv = daily.uv_index_max && daily.uv_index_max[i] !== undefined ? Math.round((Number(daily.uv_index_max[i]) || 0) * 10) / 10 : 0
    forecast.push({
      day: formatDateDayLabel(dstr, i),
      date: dstr,
      cond: wmoCodeToText(daily.weather_code && daily.weather_code[i]),
      low: Math.round(Number(daily.temperature_2m_min[i])) || 0,
      high: Math.round(Number(daily.temperature_2m_max[i])) || 0,
      pop,
      windMax: `${wmax} km/h`,
      uv,
      sunrise: sr,
      sunset: ss
    })
  }

  return {
    city: hit.name || query,
    temp: Math.round(Number(cur.temperature_2m)) || 0,
    feelsLike: cur.apparent_temperature !== undefined ? Math.round(Number(cur.apparent_temperature)) : Math.round(Number(cur.temperature_2m)) || 0,
    cond: wmoCodeToText(cur.weather_code),
    humidity: Math.round(Number(cur.relative_humidity_2m) || 0),
    aqi: `${Math.round(Number(cur.wind_speed_10m) || 0)} km/h`,
    wind: windSpeedToLevel(cur.wind_speed_10m),
    pressure: cur.pressure_msl !== undefined ? `${Math.round(Number(cur.pressure_msl))} hPa` : "--",
    forecast
  }
}

export async function fetchLiveNews(limit = 8, getJson = defaultHttpGetJson) {
  const now = new Date()
  const hh = now.getHours() < 10 ? "0" + now.getHours() : "" + now.getHours()
  const mm = now.getMinutes() < 10 ? "0" + now.getMinutes() : "" + now.getMinutes()
  try {
    const qqUrl = "https://i.news.qq.com/gw/event/pc_hot_ranking_list?ids_hash=&offset=0&page_size=14&appver=15.5_qqnews_7.1.60&rank_id=hot"
    const qq = await getJson(qqUrl)
    const rows = qq && Array.isArray(qq.idlist) && qq.idlist[0] && Array.isArray(qq.idlist[0].newslist) ? qq.idlist[0].newslist : []
    const out = []
    for (let i = 0; i < rows.length && out.length < limit; i++) {
      const r = rows[i]
      if (!r || String(r.articletype || "") === "560") continue
      const title = String(r.title || r.longtitle || "").trim()
      if (!title) continue
      const source = String((r.card && r.card.chlname) || r.source || "腾讯新闻").trim().slice(0, 18)
      const rawTime = String(r.time || "").trim()
      const timeTxt = rawTime.length >= 16 ? rawTime.slice(5, 16) : `${hh}:${mm}`
      const summary = String(r.abstract || r.nlpAbstract || title).replace(/\s+/g, " ").trim().slice(0, 240)
      out.push({title: title.slice(0, 60), source, time: timeTxt, summary, tag: `热榜 #${out.length + 1}`})
    }
    if (out.length) return out
  } catch (e) {
    // fall through to Toutiao hot board
  }

  const url = "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc"
  const json = await getJson(url)
  const rows = json && Array.isArray(json.data) ? json.data : []
  const out = []
  for (let i = 0; i < rows.length && out.length < limit; i++) {
    const title = String(rows[i].Title || "").trim()
    if (!title) continue
    out.push({
      title: title.slice(0, 60),
      source: "今日头条",
      time: `${hh}:${mm}`,
      summary: `话题热度 ${formatCnNumber(rows[i].HotValue)}：${title}`,
      tag: `热榜 #${out.length + 1}`
    })
  }
  if (!out.length) throw new Error("新闻接口未返回条目")
  return out
}

export async function fetchLiveStocks(tickersText, getJson = defaultHttpGetJson) {
  const rawList = String(tickersText || "01810.HK,000001.SH,399001.SZ")
    .split(/[,，\s]+/)
    .map((s) => normalizeStockSecid(s))
    .filter(Boolean)
  const secids = rawList.length ? rawList.slice(0, 8) : ["116.01810", "1.000001", "0.399001"]
  const url =
    "https://push2.eastmoney.com/api/qt/ulist.np/get" +
    `?fltt=2&fields=f2,f3,f4,f5,f6,f7,f8,f9,f12,f14,f15,f16,f17,f18,f20&secids=${encodeURIComponent(secids.join(","))}`
  const json = await getJson(url)
  const diff = json && json.data && Array.isArray(json.data.diff) ? json.data.diff : []
  const out = []
  for (let i = 0; i < diff.length; i++) {
    const d = diff[i]
    const price = d.f2 !== undefined && d.f2 !== "-" ? String(d.f2) : "--"
    const pctNum = Number(d.f3)
    const validPct = !isNaN(pctNum) && d.f3 !== "-"
    const change = validPct ? `${pctNum >= 0 ? "+" : ""}${pctNum.toFixed(2)}%` : "--"
    const amtNum = Number(d.f4)
    const validAmt = !isNaN(amtNum) && d.f4 !== "-" && d.f4 !== undefined
    const changeAmt = validAmt ? `${amtNum >= 0 ? "+" : ""}${amtNum.toFixed(2)}` : "--"
    const peNum = Number(d.f9)
    const pe = !isNaN(peNum) && d.f9 !== "-" && peNum !== 0 ? peNum.toFixed(2) : "--"
    out.push({
      name: String(d.f14 || d.f12 || "未知"),
      code: String(d.f12 || ""),
      price,
      change,
      changeAmt,
      up: validPct ? pctNum >= 0 : true,
      open: d.f17 !== undefined && d.f17 !== "-" ? String(d.f17) : "--",
      prevClose: d.f18 !== undefined && d.f18 !== "-" ? String(d.f18) : "--",
      high: d.f15 !== undefined && d.f15 !== "-" ? String(d.f15) : "--",
      low: d.f16 !== undefined && d.f16 !== "-" ? String(d.f16) : "--",
      volume: formatCnNumber(d.f5),
      amount: formatCnNumber(d.f6),
      amplitude: d.f7 !== undefined && d.f7 !== "-" ? `${d.f7}%` : "--",
      turnover: d.f8 !== undefined && d.f8 !== "-" ? `${d.f8}%` : "--",
      pe,
      marketCap: formatCnNumber(d.f20)
    })
  }
  if (!out.length) throw new Error("行情接口未返回数据")
  return out
}

export async function fetchAllLiveFeeds(options = {}, getJson = defaultHttpGetJson) {
  const city = options.city || "北京"
  const tickers = options.tickers || "01810.HK,000001.SH,399001.SZ"
  const weatherDays = options.weatherDays || 7
  const errors = []
  const result = {updatedAt: Date.now(), weather: null, news: [], stocks: []}

  const [wRes, nRes, sRes] = await Promise.allSettled([
    fetchLiveWeather(city, getJson, weatherDays),
    fetchLiveNews(8, getJson),
    fetchLiveStocks(tickers, getJson)
  ])

  if (wRes.status === "fulfilled") result.weather = wRes.value
  else errors.push("天气: " + (wRes.reason && wRes.reason.message ? wRes.reason.message : String(wRes.reason)))

  if (nRes.status === "fulfilled") result.news = nRes.value
  else errors.push("新闻: " + (nRes.reason && nRes.reason.message ? nRes.reason.message : String(nRes.reason)))

  if (sRes.status === "fulfilled") result.stocks = sRes.value
  else errors.push("股市: " + (sRes.reason && sRes.reason.message ? sRes.reason.message : String(sRes.reason)))

  return {feed: result, errors}
}

const VALID_REMOTE_CMDS = ["prev", "next", "play_pause", "vol_up", "vol_down", "shutter"]

export async function defaultHttpPostJson(url, payload) {
  const body = JSON.stringify(payload || {})
  const headers = {"Content-Type": "application/json", "User-Agent": "SuperBox-Companion/1.0"}
  if (typeof globalThis.AstroBox === "object" && globalThis.AstroBox && globalThis.AstroBox.network && typeof globalThis.AstroBox.network.fetch === "function") {
    const res = await globalThis.AstroBox.network.fetch(url, {method: "POST", headers, body})
    return {ok: res.status >= 200 && res.status < 300, status: res.status}
  }
  if (typeof globalThis.fetch === "function") {
    const res = await globalThis.fetch(url, {method: "POST", headers, body})
    return {ok: res.ok, status: res.status}
  }
  throw new Error("当前运行环境未提供 network.fetch 接口")
}

export async function dispatchRemoteWebhook(webhookUrl, cmd, postJson = defaultHttpPostJson) {
  const cleanCmd = String(cmd || "").trim()
  if (VALID_REMOTE_CMDS.indexOf(cleanCmd) < 0) {
    return {ok: false, detail: `不支持的遥控指令: ${cleanCmd}`}
  }
  const url = String(webhookUrl || "").trim()
  if (!/^https?:\/\/.+/i.test(url)) {
    return {ok: false, detail: "请先在 AstroBox 插件填写 Webhook/桥接地址"}
  }
  try {
    const res = await postJson(url, {cmd: cleanCmd, source: "SuperBox", ts: Date.now()})
    if (res && res.ok) {
      return {ok: true, detail: `已执行 ${cleanCmd} (HTTP ${res.status || 200})`}
    }
    return {ok: false, detail: `桥接返回 HTTP ${res ? res.status : "ERR"}`}
  } catch (e) {
    return {ok: false, detail: `无法连接桥接服务: ${e && e.message ? e.message : String(e)}`}
  }
}
