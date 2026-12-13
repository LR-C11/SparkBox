import fetch from "@system.fetch"
import {setJson} from "./storage"

/**
 * Watch-side Direct Fetch Live Feeds (100% Real Data via Xiaomi Vela @system.fetch)
 * Mirrors the AstroBox companion feed schema so both Plugin sync and Direct Fetch
 * share the exact same watch UI & split KV storage keys.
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

export const FETCH_CITY_PRESETS = [
  "北京",
  "上海",
  "广州",
  "深圳",
  "杭州",
  "成都",
  "武汉",
  "南京",
  "西安",
  "重庆",
  "香港",
  "台北"
]

export const FETCH_STOCK_PRESETS = [
  {label: "小米+A股指数", tickers: "01810.HK,000001.SH,399001.SZ"},
  {label: "港股科技", tickers: "01810.HK,00700.HK,09988.HK,03690.HK"},
  {label: "美股热门", tickers: "AAPL,NVDA,TSLA,MSFT"},
  {label: "A股核心", tickers: "000001.SH,399001.SZ,600519.SH,300750.SZ"}
]

export function wmoToText(code) {
  return WMO_DESC[Number(code)] || "多云"
}

export function windToLevel(kmh) {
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

export function formatCnNum(raw) {
  if (raw === undefined || raw === null || raw === "-") return "--"
  const v = Number(raw)
  if (isNaN(v) || v === 0) return "--"
  const av = Math.abs(v)
  if (av >= 1e12) return `${(v / 1e12).toFixed(2)}万亿`
  if (av >= 1e8) return `${(v / 1e8).toFixed(2)}亿`
  if (av >= 1e4) return `${(v / 1e4).toFixed(1)}万`
  return String(Math.round(v))
}

export function formatDayLabel(dateStr, index) {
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

export function normalizeSecid(raw) {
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

function cleanText(s, maxLen) {
  const txt = String(s || "")
    .replace(/<[^>]+>/g, "")
    .replace(/\s+/g, " ")
    .trim()
  if (txt.length > maxLen) return txt.slice(0, maxLen - 1) + "…"
  return txt
}

function nowHHMM() {
  const d = new Date()
  const hh = d.getHours() < 10 ? "0" + d.getHours() : "" + d.getHours()
  const mm = d.getMinutes() < 10 ? "0" + d.getMinutes() : "" + d.getMinutes()
  return `${hh}:${mm}`
}

export function velaFetchJson(url, cb) {
  if (!fetch || typeof fetch.fetch !== "function") {
    cb("当前设备不支持 Fetch 直连，请在设置切回插件同步", null)
    return
  }
  let settled = false
  let tId = setTimeout(() => {
    if (settled) return
    settled = true
    cb("网络请求超时", null)
  }, 15000)
  const done = (err, data) => {
    if (settled) return
    settled = true
    if (tId) {
      clearTimeout(tId)
      tId = null
    }
    cb(err, data)
  }
  try {
    fetch.fetch({
      url,
      method: "GET",
      responseType: "text",
      header: {
        Accept: "application/json",
        "User-Agent": "SparkBox-Vela/1.0"
      },
      success(res) {
        const code = res && res.code !== undefined ? Number(res.code) : 200
        if (code < 200 || code >= 300) {
          done(`HTTP ${code}`, null)
          return
        }
        const raw = res ? res.data : null
        if (raw && typeof raw === "object") {
          done(null, raw)
          return
        }
        try {
          done(null, JSON.parse(String(raw || "")))
        } catch (e) {
          done("响应 JSON 解析失败", null)
        }
      },
      fail(data, code) {
        const reason = code !== undefined ? `网络错误 ${code}` : String(data || "请求失败")
        done(reason, null)
      }
    })
  } catch (e) {
    done(String((e && e.message) || e || "Fetch 调用异常"), null)
  }
}

const CN_CITIES = {
  北京: ["北京", 39.9042, 116.4074],
  上海: ["上海", 31.2304, 121.4737],
  广州: ["广州", 23.1291, 113.2644],
  深圳: ["深圳", 22.5431, 114.0579],
  天津: ["天津", 39.0842, 117.2009],
  重庆: ["重庆", 29.563, 106.5516],
  杭州: ["杭州", 30.2741, 120.1551],
  南京: ["南京", 32.0603, 118.7969],
  武汉: ["武汉", 30.5928, 114.3055],
  成都: ["成都", 30.5728, 104.0668],
  西安: ["西安", 34.3416, 108.9398],
  苏州: ["苏州", 31.299, 120.5853],
  东莞: ["东莞", 23.0207, 113.7518],
  佛山: ["佛山", 23.0215, 113.1214],
  宁波: ["宁波", 29.8683, 121.544],
  无锡: ["无锡", 31.4912, 120.3119],
  青岛: ["青岛", 36.0671, 120.3826],
  大连: ["大连", 38.914, 121.6147],
  厦门: ["厦门", 24.4798, 118.0894],
  福州: ["福州", 26.0745, 119.2965],
  长沙: ["长沙", 28.2282, 112.9388],
  郑州: ["郑州", 34.7466, 113.6253],
  济南: ["济南", 36.6512, 117.1201],
  合肥: ["合肥", 31.8206, 117.2272],
  昆明: ["昆明", 25.0389, 102.7183],
  贵阳: ["贵阳", 26.647, 106.6302],
  南宁: ["南宁", 22.817, 108.3665],
  海口: ["海口", 20.044, 110.1999],
  三亚: ["三亚", 18.2528, 109.512],
  哈尔滨: ["哈尔滨", 45.8038, 126.535],
  长春: ["长春", 43.8171, 125.3235],
  沈阳: ["沈阳", 41.8057, 123.4315],
  石家庄: ["石家庄", 38.0428, 114.5149],
  太原: ["太原", 37.8706, 112.5489],
  呼和浩特: ["呼和浩特", 40.8426, 111.7492],
  南昌: ["南昌", 28.682, 115.8579],
  兰州: ["兰州", 36.0611, 103.8343],
  银川: ["银川", 38.4872, 106.2309],
  西宁: ["西宁", 36.6171, 101.7782],
  乌鲁木齐: ["乌鲁木齐", 43.8256, 87.6168],
  拉萨: ["拉萨", 29.6525, 91.1721],
  珠海: ["珠海", 22.271, 113.5767],
  温州: ["温州", 27.9938, 120.6994],
  香港: ["香港", 22.3193, 114.1694],
  澳门: ["澳门", 22.1987, 113.5439],
  台北: ["台北", 25.033, 121.5654],
  臺北: ["台北", 25.033, 121.5654],
  高雄: ["高雄", 22.6273, 120.3014]
}

function normalizeCityQuery(raw) {
  let q = String(raw || "北京").trim() || "北京"
  q = q.replace(/^中国\s*/, "").replace(/^[\u4e00-\u9fff]{2,3}省/, "")
  if (q.indexOf("市") > 1 && !q.endsWith("市")) {
    const p = q.split("市")[0]
    if (CN_CITIES[p]) return p
  }
  const stripped = q.replace(/(特别行政区|自治区|自治州|地区|市|区|县|省)$/, "").trim()
  return stripped.length >= 2 ? stripped : q
}

export function fetchWeatherDirect(cityName, days, cb, getJson) {
  const req = getJson || velaFetchJson
  const rawQuery = String(cityName || "北京").trim() || "北京"
  const query = normalizeCityQuery(rawQuery)
  const forecastDays = Number(days) >= 10 ? 14 : 7

  const loadForecast = (dispName, lat, lon) => {
    const fcUrl =
      `https://api.open-meteo.com/v1/forecast?latitude=${lat}&longitude=${lon}` +
      "&current=temperature_2m,apparent_temperature,relative_humidity_2m,weather_code,wind_speed_10m,pressure_msl" +
      "&daily=weather_code,temperature_2m_max,temperature_2m_min,precipitation_probability_max,wind_speed_10m_max,sunrise,sunset,uv_index_max" +
      `&timezone=auto&forecast_days=${forecastDays}`

    req(fcUrl, (err2, fc) => {
      if (err2) {
        cb(`天气拉取失败: ${err2}`, null)
        return
      }
      const cur = fc && fc.current
      const daily = fc && fc.daily
      if (!cur || !daily) {
        cb("天气接口返回为空", null)
        return
      }
      const times = daily.time || []
      const n = Math.min(forecastDays, times.length)
      const forecast = []
      for (let i = 0; i < n; i++) {
        const dstr = String(times[i])
        const sr = daily.sunrise && daily.sunrise[i] ? String(daily.sunrise[i]).slice(-5) : "--"
        const ss = daily.sunset && daily.sunset[i] ? String(daily.sunset[i]).slice(-5) : "--"
        const pop =
          daily.precipitation_probability_max && daily.precipitation_probability_max[i] !== undefined
            ? Math.round(Number(daily.precipitation_probability_max[i]) || 0)
            : 0
        const wmax =
          daily.wind_speed_10m_max && daily.wind_speed_10m_max[i] !== undefined
            ? Math.round(Number(daily.wind_speed_10m_max[i]) || 0)
            : 0
        const uv =
          daily.uv_index_max && daily.uv_index_max[i] !== undefined
            ? Math.round((Number(daily.uv_index_max[i]) || 0) * 10) / 10
            : 0
        forecast.push({
          day: formatDayLabel(dstr, i),
          date: dstr,
          cond: wmoToText(daily.weather_code && daily.weather_code[i]),
          low: Math.round(Number(daily.temperature_2m_min && daily.temperature_2m_min[i])) || 0,
          high: Math.round(Number(daily.temperature_2m_max && daily.temperature_2m_max[i])) || 0,
          pop,
          windMax: `${wmax} km/h`,
          uv,
          sunrise: sr,
          sunset: ss
        })
      }

      const weather = {
        city: dispName || query,
        temp: Math.round(Number(cur.temperature_2m)) || 0,
        feelsLike:
          cur.apparent_temperature != null
            ? Math.round(Number(cur.apparent_temperature))
            : Math.round(Number(cur.temperature_2m)) || 0,
        cond: wmoToText(cur.weather_code),
        humidity: Math.round(Number(cur.relative_humidity_2m) || 0),
        aqi: `${Math.round(Number(cur.wind_speed_10m) || 0)} km/h`,
        wind: windToLevel(cur.wind_speed_10m),
        pressure: cur.pressure_msl != null ? `${Math.round(Number(cur.pressure_msl))} hPa` : "--",
        forecast
      }

      if (getJson) {
        cb(null, weather)
        return
      }
      setJson("live_weather", weather, () => {
        setJson("live_feed_meta", {updatedAt: Date.now()}, () => cb(null, weather))
      })
    })
  }

  const preset = CN_CITIES[query] || CN_CITIES[rawQuery]
  if (preset) {
    loadForecast(preset[0], preset[1], preset[2])
    return
  }

  const geoUrl = `https://geocoding-api.open-meteo.com/v1/search?name=${encodeURIComponent(query)}&count=8&language=zh&format=json`
  req(geoUrl, (err, geo) => {
    if (err) {
      cb(`天气定位失败: ${err}`, null)
      return
    }
    const list = geo && Array.isArray(geo.results) ? geo.results : []
    const isCjk = /[\u4e00-\u9fff]/.test(query)
    let hit = list[0] || null
    if (isCjk && list.length > 1) {
      for (let i = 0; i < list.length; i++) {
        const cc = String((list[i] && list[i].country_code) || "").toUpperCase()
        if (cc === "CN" || cc === "HK" || cc === "MO" || cc === "TW") {
          hit = list[i]
          break
        }
      }
    }
    if (!hit) {
      cb(`未找到城市「${rawQuery}」`, null)
      return
    }
    loadForecast(hit.name || query, hit.latitude, hit.longitude)
  })
}

export function fetchNewsDirect(limit, cb, getJson) {
  const req = getJson || velaFetchJson
  const maxItems = Math.max(1, Math.min(10, Number(limit) || 8))
  const hhmm = nowHHMM()

  const finish = (list) => {
    if (getJson) {
      cb(null, list)
      return
    }
    setJson("live_news", list, () => {
      setJson("live_feed_meta", {updatedAt: Date.now()}, () => cb(null, list))
    })
  }

  const tryToutiao = (prevErr) => {
    const url = "https://www.toutiao.com/hot-event/hot-board/?origin=toutiao_pc"
    req(url, (err, json) => {
      if (err) {
        cb(`新闻拉取失败: ${prevErr || err}`, null)
        return
      }
      const rows = json && Array.isArray(json.data) ? json.data : []
      const out = []
      for (let i = 0; i < rows.length && out.length < maxItems; i++) {
        const title = cleanText(rows[i] && rows[i].Title, 60)
        if (!title) continue
        out.push({
          title,
          source: "今日头条",
          time: hhmm,
          summary: `话题热度 ${formatCnNum(rows[i].HotValue)}：${title}`,
          tag: `热榜 #${out.length + 1}`
        })
      }
      if (!out.length) {
        cb("新闻接口未返回条目", null)
        return
      }
      finish(out)
    })
  }

  const tryTencent = (prevErr) => {
    const qqUrl =
      "https://i.news.qq.com/gw/event/pc_hot_ranking_list?ids_hash=&offset=0&page_size=14&appver=15.5_qqnews_7.1.60&rank_id=hot"
    req(qqUrl, (err, qq) => {
      if (err) {
        tryToutiao(prevErr || err)
        return
      }
      const rows =
        qq && Array.isArray(qq.idlist) && qq.idlist[0] && Array.isArray(qq.idlist[0].newslist)
          ? qq.idlist[0].newslist
          : []
      const out = []
      for (let i = 0; i < rows.length && out.length < maxItems; i++) {
        const r = rows[i]
        if (!r || String(r.articletype || "") === "560") continue
        const title = cleanText(r.title || r.longtitle, 60)
        if (!title) continue
        const source = cleanText((r.card && r.card.chlname) || r.source || "腾讯新闻", 18)
        const rawTime = String(r.time || "").trim()
        const timeTxt = rawTime.length >= 16 ? rawTime.slice(5, 16) : hhmm
        const summary = cleanText(r.abstract || r.nlpAbstract || title, 100)
        out.push({title, source, time: timeTxt, summary, tag: `热榜 #${out.length + 1}`})
      }
      if (!out.length) {
        tryToutiao(prevErr || "腾讯热榜为空")
        return
      }
      finish(out)
    })
  }

  // Prefer lightweight Sina roll API (~20KB) first on low-RAM Vela wearables before heavier Tencent/Toutiao (~120KB)
  const sinaUrl = "https://feed.mix.sina.com.cn/api/roll/get?pageid=153&lid=2509&k=&num=12&page=1"
  req(sinaUrl, (err, json) => {
    if (err) {
      tryTencent(err)
      return
    }
    const rows = json && json.result && Array.isArray(json.result.data) ? json.result.data : []
    const out = []
    for (let i = 0; i < rows.length && out.length < maxItems; i++) {
      const r = rows[i]
      const title = cleanText(r && r.title, 60)
      if (!title) continue
      out.push({
        title,
        source: cleanText((r && r.media_name) || "新浪新闻", 18),
        time: hhmm,
        summary: cleanText((r && (r.intro || r.summary)) || title, 100),
        tag: `快讯 #${out.length + 1}`
      })
    }
    if (!out.length) {
      tryTencent("新浪新闻为空")
      return
    }
    finish(out)
  })
}

export function fetchStocksDirect(tickersText, cb, getJson) {
  const req = getJson || velaFetchJson
  const rawList = String(tickersText || "01810.HK,000001.SH,399001.SZ")
    .split(/[,，\s]+/)
    .map((s) => normalizeSecid(s))
    .filter(Boolean)
  const secids = rawList.length ? rawList.slice(0, 8) : ["116.01810", "1.000001", "0.399001"]
  const url =
    "https://push2.eastmoney.com/api/qt/ulist.np/get" +
    `?fltt=2&fields=f2,f3,f4,f5,f6,f7,f8,f9,f12,f14,f15,f16,f17,f18,f20&secids=${encodeURIComponent(secids.join(","))}`

  req(url, (err, json) => {
    if (err) {
      cb(`股市拉取失败: ${err}`, null)
      return
    }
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
        volume: formatCnNum(d.f5),
        amount: formatCnNum(d.f6),
        amplitude: d.f7 !== undefined && d.f7 !== "-" ? `${d.f7}%` : "--",
        turnover: d.f8 !== undefined && d.f8 !== "-" ? `${d.f8}%` : "--",
        pe,
        marketCap: formatCnNum(d.f20)
      })
    }
    if (!out.length) {
      cb("行情接口未返回数据", null)
      return
    }
    if (getJson) {
      cb(null, out)
      return
    }
    setJson("live_stocks", out, () => {
      setJson("live_feed_meta", {updatedAt: Date.now()}, () => cb(null, out))
    })
  })
}
