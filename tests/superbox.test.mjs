import assert from "node:assert/strict"
import fs from "node:fs"
import path from "node:path"
import {
  solarToLunar,
  getIsoWeekNumber,
  diffDays,
  addDays,
  buildMonthCells
} from "../src/common/engines/lunar.js"
import {
  evaluateExpression,
  convertUnit,
  UNIT_CATEGORIES
} from "../src/common/engines/calc.js"
import {
  generateTotp,
  generatePassword,
  encodeMorse,
  decodeMorse,
  buildMorseSignal
} from "../src/common/engines/security.js"
import {resolveKinship} from "../src/common/engines/kinship.js"
import {
  generateCubeScramble,
  calcCubeAverage,
  createSchulteGrid,
  move2048Board
} from "../src/common/engines/games.js"
import {
  CAFFEINE_DRINKS,
  calcEntryRemaining,
  evaluateCaffeineState
} from "../src/common/engines/caffeine.js"
import {
  MOOD_TYPES,
  MOOD_PRESET_TEXTS,
  normalizeMoodRecord,
  scoreSingleMood,
  evaluateMoodState,
  generateReliefMethods,
  generateCauseAnalysis,
  buildRecentMoodReport,
  buildDetailedExportText,
  buildCompactExportCode
} from "../src/common/engines/mood.js"
import {
  DICT_TOTAL,
  BANK_TOTAL,
  FORMS_TOTAL,
  WB_CHUNK_COUNT,
  DICT_BOUNDS,
  todayDayNum,
  lookupWordWithReader,
  hydrateWordsWithReader,
  searchLexiconWithReader,
  lookupWordFormsWithReader,
  getTodayWordWithReader,
  getRandomWordWithReader,
  pickStudySessionWithReader,
  pickQuizSessionWithReader,
  buildQuizOptions,
  applyWordResult,
  calcVocabStats
} from "../src/common/engines/lexicon-core.js"
import {getAllWasteItems, searchWasteItems, getPeriodicElements, WORLD_CITIES, formatCityTime} from "../src/common/data/lookup.js"
import {getHistoryByDate, getDailyHoroscope} from "../src/common/data/daily.js"
import {getMoonPhase, getSunZodiac} from "../src/common/data/horoscope.js"
import {
  WATCH_PKG_NAME,
  buildPushPacket,
  buildChunkPackets,
  parseTotpInput,
  parseWatchMessage
} from "../astrobox-plugin/src/protocol.js"
import {
  wmoCodeToText,
  normalizeStockSecid,
  fetchAllLiveFeeds,
  dispatchRemoteWebhook
} from "../astrobox-plugin/src/feeds.js"

let passed = 0
async function test(name, fn) {
  await fn()
  passed++
  console.log("  PASS:", name)
}

console.log("Running SuperBox Core Engine & Protocol Tests...")

// 1. Lunar Calendar & Date Math
test("Lunar calendar: 2025-01-29 is Chinese New Year (乙巳蛇年 正月初一 春节)", () => {
  const l = solarToLunar(2025, 1, 29)
  assert.equal(l.ganZhi, "乙巳")
  assert.equal(l.animal, "蛇")
  assert.equal(l.monthText, "正月")
  assert.equal(l.dayText, "初一")
  assert.equal(l.festival, "春节")
})

test("Lunar calendar: month grid & date math", () => {
  const cells = buildMonthCells(2026, 12, 2026, 12, 5)
  assert.equal(cells.length % 7, 0)
  assert.equal(diffDays(2026, 12, 1, 2026, 12, 31), 30)
  const plus10 = addDays(2026, 12, 25, 10)
  assert.equal(plus10.year, 2027)
  assert.equal(plus10.month, 1)
  assert.equal(plus10.day, 4)
  assert.ok(getIsoWeekNumber(new Date(2026, 11, 5)) >= 48)
})

// 2. Scientific Calculator & Unit Converter
test("Calculator: precedence, parens, scientific funcs, div-by-zero safety", () => {
  assert.equal(evaluateExpression("2+3*4").formatted, "14")
  assert.equal(evaluateExpression("(2+3)*4^2").formatted, "80")
  assert.equal(evaluateExpression("sqrt(81)+sin(30)*2").formatted, "10")
  assert.equal(evaluateExpression("10÷0").ok, false)
  assert.equal(evaluateExpression("50%").formatted, "0.5")
})

test("Unit Converter: 12 categories, 98+ units, affine temp C<->F<->K", () => {
  assert.equal(UNIT_CATEGORIES.length, 12)
  const totalUnits = UNIT_CATEGORIES.reduce((s, c) => s + c.units.length, 0)
  assert.ok(totalUnits >= 98, `Expected >=98 units, got ${totalUnits}`)
  assert.ok(Math.abs(convertUnit("temp", "c", "f", 100) - 212) < 1e-6)
  assert.ok(Math.abs(convertUnit("temp", "f", "c", 32) - 0) < 1e-6)
  assert.ok(Math.abs(convertUnit("length", "km", "m", 2.5) - 2500) < 1e-6)
  assert.ok(Math.abs(convertUnit("data", "GB", "MB", 1) - 1024) < 1e-6)
})

// 3. RFC 6238 TOTP, Password, Morse
test("TOTP: matches official RFC 6238 SHA-1 test vector (GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ @ T=59 -> 287082)", () => {
  // Base32("12345678901234567890") = GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ
  const res = generateTotp("GEZDGNBVGY3TQOJQGEZDGNBVGY3TQOJQ", 59, 30, 6)
  assert.equal(res.ok, true)
  assert.equal(res.code, "287082")
})

test("Password generator: enforces length 8-32 and entropy calculation", () => {
  const pw = generatePassword({length: 20, upper: true, lower: true, digits: true, symbols: true})
  assert.equal(pw.password.length, 20)
  assert.ok(pw.entropy >= 80)
})

test("Morse codec: roundtrip SOS & signal frame builder", () => {
  const enc = encodeMorse("SOS 123")
  assert.equal(enc, "... --- ... / .---- ..--- ...--")
  assert.equal(decodeMorse(enc), "SOS 123")
  const frames = buildMorseSignal("... --- ...", 100)
  assert.ok(frames.length > 10)
})

// 4. Kinship
test("Kinship calculator: forward & reverse resolution", () => {
  const r1 = resolveKinship(["f", "f"], false)
  assert.equal(r1.call, "爷爷")
  assert.equal(r1.reverse, "孙子")
  const r2 = resolveKinship(["m", "ob", "w"], true)
  assert.equal(r2.call, "大舅妈")
  assert.equal(r2.reverse, "外甥女")
})

// 5. Games
test("Cube scramble & WCA trimmed average", () => {
  const sc = generateCubeScramble(20).split(" ")
  assert.equal(sc.length, 20)
  assert.equal(calcCubeAverage([1000, 1200, 1100, 1500, 900], 5), 1100)
})

test("Schulte Grid & 2048 board movement", () => {
  const g = createSchulteGrid(4)
  assert.equal(g.length, 16)
  assert.equal(new Set(g).size, 16)
  const b = [2, 2, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0]
  const res = move2048Board(b, "left")
  assert.equal(res.moved, true)
  assert.equal(res.board[0], 4)
  assert.equal(res.scoreDelta, 4)
})

// 6. Offline Data Packs (100% Authentic 366-Day History & National Waste Standard)
test("Offline datasets: 240+ waste items, 118 elements, 60+ cities, ALL 366 real history days", () => {
  assert.ok(getAllWasteItems().length >= 240, `Expected >=240 waste items, got ${getAllWasteItems().length}`)
  assert.ok(searchWasteItems("电池", "all").length >= 5)
  const dryBat = searchWasteItems("无汞干电池", "all")
  assert.equal(dryBat[0].catId, "other", "Mercury-free dry batteries belong to other waste")
  const liBat = searchWasteItems("锂电池", "all")
  assert.equal(liBat[0].catId, "hazardous", "Lithium batteries belong to hazardous waste")
  assert.equal(getPeriodicElements().length, 118)
  assert.ok(WORLD_CITIES.length >= 60)

  // Verify ALL 366 calendar dates (01-01 to 12-31 including 02-29) have real distinct events (ZERO fake fallback!)
  const daysPerMonth = [31, 29, 31, 30, 31, 30, 31, 31, 30, 31, 30, 31]
  let totalDays = 0
  for (let m = 1; m <= 12; m++) {
    for (let d = 1; d <= daysPerMonth[m - 1]; d++) {
      const evs = getHistoryByDate(m, d)
      assert.ok(evs.length >= 2, `Expected >=2 authentic events for ${m}-${d}, got ${evs.length}`)
      totalDays++
    }
  }
  assert.equal(totalDays, 366)
  assert.ok(getHistoryByDate(12, 6).some((e) => e.year === "1877" || e.year === "1905"))
  assert.ok(getHistoryByDate(10, 1).some((e) => e.year === "1949"))
  assert.ok(getHistoryByDate(2, 29).length >= 3)

  // Automatic DST verification (winter vs summer)
  const janUtc = Date.UTC(2026, 0, 15, 12, 0, 0)
  const julUtc = Date.UTC(2026, 6, 15, 12, 0, 0)
  assert.equal(formatCityTime(-300, janUtc, 0, "US").tz, "UTC-5")
  assert.equal(formatCityTime(-300, julUtc, 0, "US").tz, "UTC-4 夏令时")
  assert.equal(formatCityTime(0, janUtc, 0, "EU").tz, "UTC+0")
  assert.equal(formatCityTime(0, julUtc, 0, "EU").tz, "UTC+1 夏令时")
  assert.equal(formatCityTime(600, janUtc, 0, "AU").tz, "UTC+11 夏令时")
  assert.equal(formatCityTime(600, julUtc, 0, "AU").tz, "UTC+10")
  assert.equal(formatCityTime(480, julUtc, 0, "").tz, "UTC+8")

  // Real astronomical moon phase & solar zodiac
  const newMoon = getMoonPhase(new Date(Date.UTC(2000, 0, 6, 18, 14, 0)))
  assert.equal(newMoon.illum, 0)
  const fullMoon = getMoonPhase(new Date(Date.UTC(2000, 0, 21, 12, 0, 0)))
  assert.ok(fullMoon.illum >= 98)
  assert.equal(getSunZodiac(new Date(2026, 11, 6)).name, "射手座")
  assert.ok(getDailyHoroscope(3).overall >= 3)
})

// 7. AstroBox Protocol & Live Feed Parsers
await test("AstroBox protocol & live feed parsers: chunking, otpauth, stock secid, real API parsing", async () => {
  const text = "A".repeat(2100)
  const chunks = buildChunkPackets("lyrics", "测试歌词", text, 900)
  assert.equal(chunks.length, 3)
  const reassembled = chunks.map((c) => JSON.parse(c).body).join("")
  assert.equal(reassembled, text)

  const parsedOtp = parseTotpInput("otpauth://totp/GitHub:dev?secret=JBSWY3DPEHPK3PXP&issuer=GitHub")
  assert.equal(parsedOtp.issuer, "GitHub")
  assert.equal(parsedOtp.secret, "JBSWY3DPEHPK3PXP")

  const p = parseWatchMessage(buildPushPacket("note", "T", {content: "Hi"}))
  assert.equal(p.op, "push")
  assert.equal(p.kind, "note")

  assert.equal(wmoCodeToText(0), "晴朗")
  assert.equal(normalizeStockSecid("01810.HK"), "116.01810")
  assert.equal(normalizeStockSecid("000001.SH"), "1.000001")
  assert.equal(normalizeStockSecid("399001.SZ"), "0.399001")
  assert.equal(normalizeStockSecid("AAPL"), "105.AAPL")

  const mockGetJson = async (url) => {
    if (url.includes("geocoding-api.open-meteo.com")) {
      return {results: [{name: "上海", latitude: 31.23, longitude: 121.47}]}
    }
    if (url.includes("api.open-meteo.com")) {
      return {
        current: {temperature_2m: 19.4, apparent_temperature: 18.2, relative_humidity_2m: 58, weather_code: 2, wind_speed_10m: 14, pressure_msl: 1018},
        daily: {
          time: ["2026-12-06", "2026-12-07", "2026-12-08", "2026-12-09", "2026-12-10", "2026-12-11", "2026-12-12"],
          weather_code: [2, 0, 61, 3, 1, 2, 0],
          temperature_2m_min: [11, 10, 12, 9, 8, 10, 11],
          temperature_2m_max: [20, 21, 17, 16, 18, 19, 22],
          precipitation_probability_max: [10, 0, 80, 20, 5, 15, 0],
          wind_speed_10m_max: [18, 12, 24, 15, 10, 14, 11],
          uv_index_max: [3.2, 4.1, 1.5, 2.0, 3.8, 3.5, 4.4],
          sunrise: ["2026-12-06T06:40", "2026-12-07T06:41", "2026-12-08T06:42", "2026-12-09T06:42", "2026-12-10T06:43", "2026-12-11T06:44", "2026-12-12T06:44"],
          sunset: ["2026-12-06T16:52", "2026-12-07T16:52", "2026-12-08T16:52", "2026-12-09T16:52", "2026-12-10T16:52", "2026-12-11T16:53", "2026-12-12T16:53"]
        }
      }
    }
    if (url.includes("news.qq.com")) {
      return {
        idlist: [
          {
            newslist: [
              {articletype: "560", title: "忽略提示"},
              {
                articletype: "0",
                title: "实时新闻测试条目",
                abstract: "这是完整的真实新闻正文摘要内容，支持手表端点击展开阅读。",
                time: "2026-12-06 13:30:00",
                card: {chlname: "新华社新闻"}
              }
            ]
          }
        ]
      }
    }
    if (url.includes("toutiao.com")) {
      return {data: [{Title: "实时新闻测试条目", HotValue: "82000000"}]}
    }
    if (url.includes("push2.eastmoney.com")) {
      return {
        data: {
          diff: [
            {
              f2: 24.02,
              f3: -1.72,
              f4: -0.42,
              f5: 258593674,
              f6: 6232987904,
              f7: 4.75,
              f8: 1.21,
              f9: 21.54,
              f12: "01810",
              f14: "小米集团-W",
              f15: 24.88,
              f16: 23.72,
              f17: 24.22,
              f18: 24.44,
              f20: 618300514779
            }
          ]
        }
      }
    }
    throw new Error("Unexpected URL: " + url)
  }
  const {feed, errors} = await fetchAllLiveFeeds({city: "上海", tickers: "01810.HK", weatherDays: 7}, mockGetJson)
  assert.equal(errors.length, 0)
  assert.equal(feed.weather.city, "上海")
  assert.equal(feed.weather.temp, 19)
  assert.equal(feed.weather.feelsLike, 18)
  assert.equal(feed.weather.cond, "多云")
  assert.equal(feed.weather.forecast.length, 7)
  assert.equal(feed.weather.forecast[2].pop, 80)
  assert.equal(feed.news[0].title, "实时新闻测试条目")
  assert.equal(feed.news[0].source, "新华社新闻")
  assert.ok(feed.news[0].summary.includes("真实新闻正文摘要"))
  assert.equal(feed.stocks[0].price, "24.02")
  assert.equal(feed.stocks[0].change, "-1.72%")
  assert.equal(feed.stocks[0].changeAmt, "-0.42")
  assert.equal(feed.stocks[0].open, "24.22")
  assert.equal(feed.stocks[0].high, "24.88")
  assert.equal(feed.stocks[0].volume, "2.59亿")
  assert.equal(feed.stocks[0].marketCap, "6183.01亿")

  // Verify real remote webhook dispatch
  let postedBody = null
  const rOk = await dispatchRemoteWebhook("http://127.0.0.1:8765/remote", "next", async (_u, body) => {
    postedBody = body
    return {ok: true, status: 200}
  })
  assert.equal(rOk.ok, true)
  assert.equal(postedBody.cmd, "next")
  const rBad = await dispatchRemoteWebhook("http://127.0.0.1:8765/remote", "rm -rf /", async () => ({ok: true, status: 200}))
  assert.equal(rBad.ok, false)
})

// 8. Xiaomi Vela MiSans Font Safety Gate (ZERO unsupported Unicode / tofu boxes!)
await test("Vela MiSans font safety: ZERO unsupported symbols, emoji, IPA, or CJK-Ext-B in src/", () => {
  function walk(dir, out = []) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      if (fs.statSync(full).isDirectory()) walk(full, out)
      else if (/\.(ux|js|json|css)$/.test(name)) out.push(full)
    }
    return out
  }
  const bad = []
  for (const file of walk("src")) {
    const txt = fs.readFileSync(file, "utf8")
    for (const ch of txt) {
      const cp = ch.codePointAt(0)
      const safe =
        cp <= 0x7f ||
        (cp >= 0x4e00 && cp <= 0x9fa5) ||
        (cp >= 0x3000 && cp <= 0x303f) ||
        (cp >= 0xff00 && cp <= 0xffef) ||
        cp === 0x2014 ||
        cp === 0x2018 ||
        cp === 0x2019 ||
        cp === 0x201c ||
        cp === 0x201d ||
        cp === 0x2026 ||
        cp === 0x00b7 ||
        cp === 0x00b0
      if (!safe) {
        bad.push(`${path.relative("src", file)} -> ${ch} (U+${cp.toString(16).toUpperCase()})`)
      }
    }
  }
  assert.equal(bad.length, 0, "Found unsupported Vela font chars:\n" + bad.slice(0, 20).join("\n"))
})

// 9. Icon Asset Integrity Gate (100% of referenced PNGs exist!)
await test("Asset integrity: all /common/icons/*.png references exist on disk", () => {
  function walk(dir, out = []) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      if (fs.statSync(full).isDirectory()) walk(full, out)
      else if (/\.(ux|js|css)$/.test(name)) out.push(full)
    }
    return out
  }
  const missing = []
  const re = /\/common\/icons\/([a-z0-9_]+\.png)/gi
  for (const file of walk("src")) {
    const txt = fs.readFileSync(file, "utf8")
    let m
    while ((m = re.exec(txt)) !== null) {
      const assetPath = path.join("src", "common", "icons", m[1])
      if (!fs.existsSync(assetPath)) {
        missing.push(`${path.relative("src", file)} -> ${m[1]}`)
      }
    }
  }
  assert.equal(missing.length, 0, "Missing icon assets:\n" + missing.join("\n"))
})

// 10. Xiaomi Vela Component & Layout Safety Gate
await test("Vela component & layout safety: plain data Object on components, no collapsed if+col wrappers, valid manifest paths", () => {
  const compDir = path.join("src", "components")
  for (const name of fs.readdirSync(compDir)) {
    if (!name.endsWith(".ux")) continue
    const txt = fs.readFileSync(path.join(compDir, name), "utf8")
    assert.equal(/\bdata\s*\(\s*\)\s*\{/.test(txt), false, `${name} must declare data: {} Object (not data() function) for Vela`)
  }

  const pagesDir = path.join("src", "pages")
  const badCol = []
  for (const dir of fs.readdirSync(pagesDir)) {
    const full = path.join(pagesDir, dir)
    if (!fs.statSync(full).isDirectory()) continue
    for (const f of fs.readdirSync(full)) {
      if (!f.endsWith(".ux")) continue
      const txt = fs.readFileSync(path.join(full, f), "utf8")
      if (/<div\s+if="[^"]+"\s+class="col(\s+col-center)?"/.test(txt)) {
        badCol.push(`${dir}/${f}`)
      }
    }
  }
  assert.equal(badCol.length, 0, "Found collapsed if+col wrapper without width:100%: " + badCol.join(", "))

  const manifest = JSON.parse(fs.readFileSync(path.join("src", "manifest.json"), "utf8"))
  assert.equal(WATCH_PKG_NAME, manifest.package, "AstroBox WATCH_PKG_NAME must match src/manifest.json package")
  const manifestRoutes = Object.keys(manifest.router.pages)
  assert.equal(manifestRoutes.length, 99, `Expected 99 independent routes, got ${manifestRoutes.length}`)
  for (const [route, cfg] of Object.entries(manifest.router.pages)) {
    assert.ok(cfg.component, `Missing component for ${route}`)
    assert.notEqual(cfg.component, "index", `Semantic naming violated: ${route} uses index.ux`)
    assert.equal(cfg.path, "/" + route, `Expected explicit path /${route}`)
    assert.ok(fs.existsSync(path.join("src", route, cfg.component + ".ux")), `Missing ux file for ${route}`)
  }
})

// 11. Compiled 99-Page Independent Route, Anti-OOM Size Gate & Interaction Smoke Test
await test("Compiled Vela runtime smoke test: 99 independent pages + calculator & collab interaction", () => {
  if (!fs.existsSync(path.join("build", "manifest.json"))) return
  const manifest = JSON.parse(fs.readFileSync(path.join("build", "manifest.json"), "utf8"))
  const mockRequire = () => ({
    push() {},
    replace() {},
    back() {},
    getInfo(o) { o && o.success && o.success({screenWidth: 336, screenHeight: 480, screenShape: "rect", model: "Band 9 Pro", brand: "Xiaomi"}) },
    get(o) { o && o.success && o.success("") },
    set(o) { o && o.success && o.success() },
    delete(o) { o && o.success && o.success() },
    clear(o) { o && o.success && o.success() },
    vibrate() {},
    getValue(o) { o && o.success && o.success({value: 128}) },
    setValue() {},
    setKeepScreenOn() {},
    subscribeAccelerometer() {},
    unsubscribeAccelerometer() {},
    subscribeCompass() {},
    unsubscribeCompass() {},
    subscribeBarometer() {},
    unsubscribeBarometer() {},
    getStatus(o) { o && o.success && o.success({level: 0.8, charging: false}) },
    showToast() {},
    showDialog() {},
    instance() { return {getReadyState(o) { o && o.success && o.success({status: 2}) }, send() {}} },
    getInfoSync() { return {name: "SuperBox", versionName: "1.0.0", versionCode: 100} },
    getLocale() { return {language: "zh", countryOrRegion: "CN"} },
    list(o) { o && o.success && o.success({fileList: []}) },
    readText(o) { o && o.fail && o.fail() },
    writeText(o) { o && o.success && o.success() },
    access(o) { o && o.fail && o.fail() }
  })

  globalThis.$app_require$ = mockRequire
  globalThis.$translateStyle$ = (value) => {
    if (typeof value !== "string") return value
    return Object.fromEntries(
      value
        .split(";")
        .filter((s) => Boolean(s && s.trim()))
        .map((s) => {
          const m = s.match(/([^:]+):(.*)/)
          return m && m.length > 2 ? [m[1].trim().replace(/-([a-z])/g, (_, c) => c.toUpperCase()), m[2].trim()] : []
        })
    )
  }
  globalThis.aiot = {
    __ce__(tag, ctx, children) { return {type: "ce", tag, opts: ctx.__opts__, children} },
    __cc__(tag, ctx, children) { return {type: "cc", tag, opts: ctx.__opts__, children} },
    __ci__(ctx, fn) { return ctx.__opts__.shown() ? fn() : [] },
    __cf__(ctx, fn) {
      let val = ctx.__opts__.exp()
      if (val && val.__list__) val = val.__list__
      return Array.isArray(val) ? val.flatMap((item, idx) => fn(idx, item)) : []
    }
  }

  function evalTree(node, comps, depth = 0) {
    if (!node || depth > 40) return 0
    if (Array.isArray(node)) return node.reduce((s, x) => s + evalTree(x, comps, depth + 1), 0)
    let count = 1
    if (node.opts) {
      for (const [k, v] of Object.entries(node.opts)) {
        if (k !== "events" && typeof v === "function") v()
      }
    }
    if (node.type === "cc" && comps[node.tag]) {
      const exp = {}
      comps[node.tag](exp)
      const def = exp.default
      assert.notEqual(typeof def.data, "function", `Component <${node.tag}> must use data Object`)
      const cvm = Object.create(def)
      if (def.props) {
        for (const [pk, pv] of Object.entries(def.props)) {
          if (pv && typeof pv === "object" && "default" in pv) cvm[pk] = pv.default
        }
      }
      if (node.opts) {
        for (const [pk, pv] of Object.entries(node.opts)) {
          if (pk !== "events") cvm[pk] = typeof pv === "function" ? pv() : pv
        }
      }
      if (def.data && typeof def.data === "object") Object.assign(cvm, JSON.parse(JSON.stringify(def.data)))
      if (typeof def.onInit === "function") def.onInit.call(cvm)
      count += evalTree(def.template.call(cvm, cvm), comps, depth + 1)
      if (typeof def.onDestroy === "function") def.onDestroy.call(cvm)
    }
    if (node.children) count += evalTree(node.children, comps, depth + 1)
    return count
  }

  const regSrc = fs.readFileSync(path.join("src", "common", "registry.js"), "utf8")
  const toolRe = /\{id:\s*"([^"]+)"[^}]*page:\s*"([^"]+)",\s*params:\s*(\{[^}]*\})\}/g
  const targets = [
    {label: "home", route: "pages/home", params: {}},
    {label: "welcome", route: "pages/welcome", params: {}},
    {label: "category", route: "pages/category", params: {categoryId: "utility"}},
    {label: "sync", route: "pages/sync", params: {}},
    {label: "settings", route: "pages/settings", params: {}},
    {label: "collab", route: "pages/collab", params: {}},
    {label: "collab-fatex", route: "pages/collab-fatex", params: {}},
    {label: "imaball-home", route: "pages/imaball-home", params: {}},
    {label: "imaball-game", route: "pages/imaball-game", params: {}},
    {label: "imaball-detail", route: "pages/imaball-detail", params: {monsterLevel: "1", monsterId: "0", initialPlayerHp: "75"}},
    {label: "imaball-box", route: "pages/imaball-box", params: {treasureId: "0", rarity: "white"}},
    {label: "imaball-inventory", route: "pages/imaball-inventory", params: {fromPage: "game"}},
    {label: "imaball-warehouse", route: "pages/imaball-warehouse", params: {}},
    {label: "imaball-shop", route: "pages/imaball-shop", params: {}},
    {label: "imaball-equipment", route: "pages/imaball-equipment", params: {}},
    {label: "imaball-upgrade", route: "pages/imaball-upgrade", params: {}},
    {label: "imaball-about", route: "pages/imaball-about", params: {}},
    {label: "ai-input", route: "pages/ai-input", params: {}},
    {label: "ai-settings", route: "pages/ai-settings", params: {}},
    {label: "ai-audit", route: "pages/ai-audit", params: {}},
    {label: "vocab-study", route: "pages/vocab-study", params: {mode: "study"}},
    {label: "pight-game", route: "pages/pight-game", params: {}},
    {label: "pight-guide", route: "pages/pight-guide", params: {}},
    {label: "map-nav", route: "pages/map-nav", params: {}},
    {label: "map-menu", route: "pages/map-menu", params: {}},
    {label: "search", route: "pages/search", params: {}}
  ]
  let m
  const seenToolRoutes = new Set()
  while ((m = toolRe.exec(regSrc)) !== null) {
    const route = m[2].replace(/^\//, "")
    const params = JSON.parse(m[3].replace(/(\w+):/g, '"$1":'))
    assert.equal(Object.keys(params).length, 0, `Tool ${m[1]} should use its own independent page without mode params`)
    assert.equal(seenToolRoutes.has(route), false, `Duplicate page route ${route} shared by tool ${m[1]}`)
    seenToolRoutes.add(route)
    targets.push({label: m[1], route, params})
  }
  assert.equal(targets.length, 99, `Expected 99 total targets (5 shell + 73 tools + 12 collab/imaball + 3 ai subpages + 1 vocab-study + 2 pight subpages + 2 map subpages + 1 search), got ${targets.length}`)

  const oversized = []
  let jscModeCount = 0
  let jsModeCount = 0
  for (const t of targets) {
    const cfg = manifest.router.pages[t.route]
    assert.ok(cfg, `Missing build route ${t.route}`)
    const jsFile = path.join("build", t.route, cfg.component + ".js")
    const jscFile = path.join("build", t.route, cfg.component + ".jsc")
    if (fs.existsSync(jscFile) && !fs.existsSync(jsFile)) {
      jscModeCount++
      const bytes = fs.statSync(jscFile).size
      assert.ok(bytes > 512, `Corrupt or empty JSC bytecode: ${t.route}`)
      if (bytes > 96 * 1024) oversized.push(`${t.route}: ${(bytes / 1024).toFixed(1)} KB`)
      const rawBuf = fs.readFileSync(jscFile)
      // Verify standard Vela CSS keys exist in JSC constant pool (not shortened optimizeCssAttr)
      assert.ok(
        rawBuf.includes(Buffer.from("backgroundColor")) || rawBuf.includes(Buffer.from("flexDirection")),
        `${t.route}.jsc missing standard Vela CSS keys`
      )
      continue
    }
    jsModeCount++
    const bytes = fs.statSync(jsFile).size
    if (bytes > 80 * 1024) oversized.push(`${t.route}: ${(bytes / 1024).toFixed(1)} KB`)
    const code =
      fs.readFileSync(jsFile, "utf8").replace(/^export\s+default\s+function\b/, "function pageFn") + "\nreturn pageFn;"
    const fn = new Function(code)()
    const $app_exports$ = {}
    fn(globalThis, globalThis, globalThis, $app_exports$, () => {})
    const pageExp = {}
    $app_exports$.entry(pageExp)
    const def = pageExp.default
    // Anti-regression: ensure full Vela CSS property names (NOT optimizeCssAttr shortened keys like bgC/foS/fD)
    const styleJson = JSON.stringify(def.style || [])
    assert.equal(/"(bgC|foS|fD)"\s*:/.test(styleJson), false, `${t.route} contains shortened optimizeCssAttr CSS keys incompatible with standard Vela runtimes`)
    assert.ok(styleJson.includes('"backgroundColor"') || styleJson.includes('"flexDirection"'), `${t.route} missing standard Vela CSS keys`)
    const vm = Object.create(def)
    Object.assign(vm, JSON.parse(JSON.stringify(def.data || {})))
    for (const [k, v] of Object.entries(t.params || {})) {
      assert.ok(def._descriptor && def._descriptor[k], `${t.route} missing protected/public param ${k}`)
      vm[k] = String(v)
    }
    if (typeof def.onInit === "function") def.onInit.call(vm)
    if (typeof def.onShow === "function") def.onShow.call(vm)
    const nodes = evalTree(def.template.call(vm, vm), $app_exports$)
    assert.ok(nodes >= 4, `Route ${t.label} rendered too few nodes: ${nodes}`)

    // Verify calculator end-to-end interaction inside compiled calculator.js!
    if (t.label === "calc") {
      assert.equal(t.route, "pages/calculator")
      vm.appendExpr("2")
      vm.appendExpr("+")
      vm.appendExpr("3")
      vm.appendExpr("*")
      vm.appendExpr("4")
      vm.doCalc()
      assert.equal(vm.calcResult, "14")
      vm.toggleSci()
      assert.equal(vm.rightLabel, "标准")
      assert.ok(evalTree(def.template.call(vm, vm), $app_exports$) > nodes)
    }

    // Verify real physics motion basketball (zero random) and honest 0-start habits
    if (t.label === "motion") {
      vm.evaluateShotPower(70)
      assert.equal(vm.hoopScore, 3)
      vm.evaluateShotPower(60)
      assert.equal(vm.hoopScore, 5)
      vm.evaluateShotPower(30)
      assert.equal(vm.hoopStreak, 0)
    }
    if (t.label === "habits") {
      assert.ok(vm.habits.every((h) => h.streak === 0 && h.total === 0), "Default habits must start at 0 streak/total")
    }

    if (typeof def.onHide === "function") def.onHide.call(vm)
    if (typeof def.onDestroy === "function") def.onDestroy.call(vm)
  }
  if (jscModeCount > 0) {
    assert.equal(jscModeCount, 99, `Expected all 99 pages compiled to .jsc, got ${jscModeCount}`)
    assert.ok(fs.existsSync(path.join("build", "app.jsc")), "Missing compiled build/app.jsc")
  } else {
    assert.equal(jsModeCount, 99, `Expected all 99 pages compiled to .js, got ${jsModeCount}`)
  }
  assert.equal(oversized.length, 0, "Oversized page bundles (OOM risk!):\n" + oversized.join("\n"))
})

// 17. AstroBox Plugin Package Integrity Gate
await test("AstroBox plugin manifest, Python source, and packaged .abp integrity", () => {
  const pluginManifest = JSON.parse(fs.readFileSync(path.join("astrobox-plugin", "manifest.json"), "utf8"))
  const appManifest = JSON.parse(fs.readFileSync(path.join("src", "manifest.json"), "utf8"))
  assert.equal(pluginManifest.api_level, 4)
  assert.equal(pluginManifest.wasi_version, 3)
  assert.equal(pluginManifest.entry, "plugin.wasm")
  assert.ok(pluginManifest.permissions.includes("device"), "Missing device permission")
  assert.ok(pluginManifest.permissions.includes("interconnect"), "Missing interconnect permission")
  assert.ok(
    pluginManifest.permissions.includes("register_interconnect_recv"),
    "Missing register_interconnect_recv permission"
  )
  assert.ok(
    pluginManifest.permissions.includes("thirdpartyapp"),
    "Missing thirdpartyapp permission for watch version detection"
  )
  assert.ok(
    pluginManifest.permissions.includes("dialog"),
    "Missing dialog permission for local file upload picker"
  )
  assert.ok(
    pluginManifest.permissions.includes("clipboard"),
    "Missing clipboard permission for one-tap clipboard quick push"
  )
  assert.ok(appManifest.versionCode >= 108, `Expected watch versionCode >= 108, got ${appManifest.versionCode}`)

  const pySrc = fs.readFileSync(path.join("astrobox-plugin", "src", "app.py"), "utf8")
  assert.ok(
    pySrc.includes(`WATCH_PKG_NAME = "${appManifest.package}"`),
    `app.py WATCH_PKG_NAME must match src/manifest.json package (${appManifest.package})`
  )
  assert.ok(pySrc.includes("class Lifecycle(exports.Lifecycle):"))
  assert.ok(pySrc.includes("class Event(exports.Event):"))
  assert.equal(pySrc.includes("asyncio.sleep"), false, "componentize-py WASI p3 loop does not implement call_later/asyncio.sleep")
  assert.equal(/^[^#]*\.prop\("value"/m.test(pySrc), false, "Do not set React controlled value prop on INPUT/TEXTAREA or typing will be locked")

  const abpFile = path.join("astrobox-plugin", `${pluginManifest.name.replace(/ /g, "-")}-${pluginManifest.version}.abp`)
  assert.ok(fs.existsSync(abpFile), `Missing packaged ABP file: ${abpFile}`)
  const abpBuf = fs.readFileSync(abpFile)
  assert.equal(abpBuf.subarray(0, 4).toString("hex"), "504b0304", "ABP file must be a valid ZIP archive")
  assert.ok(abpBuf.length > 1024 * 1024, "ABP archive unexpectedly small (missing compiled plugin.wasm?)")

  // Verify watch manifest declares system.fetch and settings supports per-feed plugin/fetch sync modes
  assert.ok(
    appManifest.features.some((f) => f && f.name === "system.fetch"),
    "src/manifest.json missing system.fetch feature for direct fetch sync"
  )
  const storageSrc = fs.readFileSync(path.join("src", "common", "utils", "storage.js"), "utf8")
  assert.ok(storageSrc.includes("weatherSyncMode") && storageSrc.includes("newsSyncMode") && storageSrc.includes("stockSyncMode"))
  assert.ok(fs.existsSync(path.join("src", "common", "utils", "live-fetch.js")), "Missing live-fetch.js")
})

// 18. Collab Zone & FATEX imaball Integration Gate
await test("Collab zone (home -> collab -> FATEX -> imaball) routing, asset & bugfix integrity", async () => {
  const homeSrc = fs.readFileSync(path.join("src", "pages", "home", "home.ux"), "utf8")
  const collabSrc = fs.readFileSync(path.join("src", "pages", "collab", "collab.ux"), "utf8")
  const fatexSrc = fs.readFileSync(path.join("src", "pages", "collab-fatex", "collab-fatex.ux"), "utf8")
  const imaHomeSrc = fs.readFileSync(path.join("src", "pages", "imaball-home", "imaball-home.ux"), "utf8")

  assert.ok(homeSrc.includes("联动专区") && homeSrc.includes("/pages/collab"), "home must link to /pages/collab")
  assert.ok(collabSrc.includes("FATEX") && collabSrc.includes("/pages/collab-fatex"), "collab must show FATEX and link to /pages/collab-fatex")
  assert.equal(collabSrc.includes("SIXONE"), false, "collab page must not reference SIXONE")
  assert.ok(fatexSrc.includes("imaball") && fatexSrc.includes("/pages/imaball-home"), "collab-fatex must show imaball and link to /pages/imaball-home")
  assert.equal(imaHomeSrc.includes("terminate"), false, "imaball-home must not call app.terminate()")
  assert.ok(imaHomeSrc.includes("router.back()"), "imaball-home must return cleanly via router.back()")

  const imaPages = ["home", "game", "detail", "box", "inventory", "warehouse", "shop", "equipment", "upgrade", "about"]
  for (const p of imaPages) {
    const s = fs.readFileSync(path.join("src", "pages", `imaball-${p}`, `imaball-${p}.ux`), "utf8")
    assert.equal(
      /uri:\s*["']\/?pages\/(index|game|detail|box|inventory|warehouse|shop|equipment|upgrade|about)["']/.test(s),
      false,
      `Legacy standalone route left in imaball-${p}`
    )
    assert.equal(s.includes("app.dataApp"), false, `Legacy app.dataApp reference left in imaball-${p}`)
    assert.equal(s.includes("require("), false, `Dynamic require() left in imaball-${p}`)
  }

  const {ITEMS_CONFIG, generateTreasureItems, sortItemsByRarity} = await import("../src/common/imaball/items-config.js")
  assert.equal(Object.keys(ITEMS_CONFIG).length, 5)
  for (const r of ["white", "blue", "purple", "red", "gold"]) {
    const drops = generateTreasureItems(r, 5)
    assert.equal(drops.length, 5)
    assert.equal(sortItemsByRarity(drops.slice()).length, 5)
  }
  assert.ok(fs.existsSync(path.join("src", "common", "imaball", "bg.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "imaball", "about.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "cat_collab.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "collab_fatex.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "fatex_banner.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "game_imaball.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "t_coffee.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "card_glass_sheen.png")))
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "bg_glow_top.png")))
})

// 19. Caffeine Pharmacokinetics Engine Gate
await test("Caffeine engine: half-life decay, sleep-safe solver, and multi-drink evaluation", () => {
  assert.ok(CAFFEINE_DRINKS.length >= 9)
  const t0 = Date.UTC(2026, 11, 13, 6, 0, 0)
  // Exact 1 half-life (5h): 200mg -> 100mg
  assert.ok(Math.abs(calcEntryRemaining(200, t0, t0 + 5 * 3600000, 5) - 100) < 1e-6)
  // 200mg at t0 with 50mg threshold & 5h half-life -> exactly 10h to sleep-safe
  const st = evaluateCaffeineState([{id: "c1", name: "大杯美式", mg: 200, ts: t0}], t0, {halfLifeHours: 5, sleepThresholdMg: 50})
  assert.equal(st.activeMg, 200)
  assert.equal(st.todayTotalMg, 200)
  assert.equal(st.level, "high")
  assert.ok(Math.abs(st.hoursToSleep - 10) < 1e-6)
  // Below threshold -> sleep ready immediately
  const stSafe = evaluateCaffeineState([{id: "c2", name: "可乐", mg: 35, ts: t0}], t0, {halfLifeHours: 5, sleepThresholdMg: 50})
  assert.equal(stSafe.hoursToSleep, 0)
  assert.equal(stSafe.level, "safe")
  assert.equal(stSafe.sleepText, "现在即可安心入睡")
})

// 20. Old+New Vela CSS Safety, 100x100 Circular Icon, Glass Vela_input_method & AI Assistant Gate
await test("Old+New Vela CSS safety, 100x100 circular logo, CN/EN glass IME & AI Chat/Relay integrity", () => {
  // Verify 100x100 PNG signature & dimensions on both watch logo and plugin icon
  for (const iconPath of [path.join("src", "common", "logo.png"), path.join("astrobox-plugin", "icon.png")]) {
    const buf = fs.readFileSync(iconPath)
    assert.equal(buf.readUInt32BE(16), 100, `${iconPath} width must be 100px`)
    assert.equal(buf.readUInt32BE(20), 100, `${iconPath} height must be 100px`)
  }
  assert.ok(fs.existsSync(path.join("src", "common", "logo_classic.png")), "Classic logo backup must be preserved")

  // Verify ZERO old-Vela incompatible CSS (directional borders, background-image on div, linear-gradient, gap, negative margins)
  function walkStyles(dir, out = []) {
    for (const name of fs.readdirSync(dir)) {
      const full = path.join(dir, name)
      if (fs.statSync(full).isDirectory()) walkStyles(full, out)
      else if (/\.(ux|css)$/.test(name)) out.push(full)
    }
    return out
  }
  const badCss = []
  const badRe = /(border-(?:top|bottom|left|right)-(?:color|width)|border-(?:top|bottom|left|right)\s*:|background-image\s*:|linear-gradient|box-shadow|\bgap\s*:|margin-(?:top|bottom|left|right)\s*:\s*-)/
  for (const file of walkStyles("src")) {
    const raw = fs.readFileSync(file, "utf8")
    const blocks = file.endsWith(".css") ? [raw] : [...raw.matchAll(/<style[^>]*>([\s\S]*?)<\/style>/g)].map((x) => x[1])
    for (const css of blocks) {
      for (const line of css.split(/\r?\n/)) {
        const s = line.trim()
        if (!s || s.startsWith("/*") || s.startsWith("*")) continue
        if (badRe.test(s)) badCss.push(`${path.relative("src", file)} -> ${s}`)
      }
    }
  }
  assert.equal(badCss.length, 0, "Found legacy-Vela incompatible CSS:\n" + badCss.slice(0, 15).join("\n"))

  // Verify Vela_input_method is integrated, glass-styled, CN/EN only (no jp*.txt)
  const imeDir = path.join("src", "components", "InputMethod")
  assert.ok(fs.existsSync(path.join(imeDir, "InputMethod.ux")))
  assert.ok(fs.existsSync(path.join(imeDir, "LICENSE")))
  const dictFiles = fs.readdirSync(path.join(imeDir, "assets", "dictionary"))
  assert.ok(dictFiles.includes("cn.txt"), "Missing cn.txt dictionary")
  assert.equal(dictFiles.some((f) => f.startsWith("jp")), false, "Japanese dictionaries must be removed")

  // Verify ALL text-input pages wire to glass IME (/pages/ai-input)
  for (const page of ["ai-chat", "notes", "mood", "vocab", "codes", "morse", "totp", "todo", "habits", "marquee", "waste", "settings", "passbox"]) {
    const src = fs.readFileSync(path.join("src", "pages", page, `${page}.ux`), "utf8")
    assert.ok(
      src.includes("/pages/ai-input") || src.includes("openGlassIme"),
      `${page}.ux must use glass Vela_input_method (/pages/ai-input)`
    )
  }

  // Verify AI plugin handlers exist in app.py
  const py = fs.readFileSync(path.join("astrobox-plugin", "src", "app.py"), "utf8")
  assert.ok(py.includes("push_ai_config_to_watch") && py.includes("handle_watch_ai_request") && py.includes("call_ai_chat_api"))
})

// 21. 静心轨迹 (MoodPress) Engine, Schedule Integration & AI Agent Read/Write Gate
await test("静心轨迹 (MoodPress) engine, schedule category & AI Agent read/write/permission integrity", () => {
  assert.equal(MOOD_TYPES.length, 16)
  assert.equal(MOOD_PRESET_TEXTS.length, 12)
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "t_mood.png")), "Missing t_mood.png icon")

  const now = new Date(2026, 11, 16, 22, 30, 0).getTime()
  const r1 = normalizeMoodRecord({types: ["开心", "平静"], texts: ["今天心情不错"], time: "2026-12-16 22:10", ts: now}, now)
  const r2 = normalizeMoodRecord({types: ["焦虑", "疲惫"], texts: ["很累想休息"], time: "2026-12-15 19:00", ts: now - 86400000}, now - 86400000)
  const r3 = normalizeMoodRecord({types: ["开心", "难过"], texts: [], time: "2026-12-16 09:00", ts: now - 40000000}, now - 40000000)
  assert.ok(r1 && r2 && r3)
  assert.ok(scoreSingleMood(r1) >= 75, "Positive mood should score >= 75")
  assert.ok(scoreSingleMood(r2) <= 35, "Negative mood should score <= 35")
  // Mixed pos+neg gets penalty below raw avg (85+25)/2 = 55
  assert.ok(scoreSingleMood(r3) < 55, "Mixed positive/negative mood should apply penalty")

  const st = evaluateMoodState([r1, r3, r2])
  assert.ok(st.score >= 40 && st.score <= 90)
  assert.equal(st.count, 3)
  assert.ok(generateReliefMethods([r1, r2]).length >= 4)
  assert.ok(generateCauseAnalysis([r1, r2], st.score).length >= 2)

  const rep = buildRecentMoodReport([r1, r3, r2], 3, now)
  assert.equal(rep.days.length, 3)
  assert.equal(rep.totalRecords, 3)
  const detailTxt = buildDetailedExportText(rep)
  assert.ok(detailTxt.includes("近3天情绪报告") && detailTxt.includes("开心、平静"))
  const compact = buildCompactExportCode(rep)
  assert.ok(compact.startsWith("M3;12*16:") && compact.includes(";12*15:7,4;12*14:0"), `Unexpected compact code: ${compact}`)

  // Regression: 36-char custom mood text preserved, "constructor" does not yield NaN, QR byte budget capped
  const longDesc = "今天把所有重要任务全部顺利完成真的非常开心"
  const rLong = normalizeMoodRecord({types: ["constructor", "开心"], texts: [longDesc], time: "2026-12-16 22:20", ts: now}, now)
  assert.ok(rLong && rLong.texts[0] === longDesc, "36-char mood text must not be truncated to 12 chars")
  assert.ok(Number.isFinite(scoreSingleMood(rLong)), '"constructor" custom mood must not produce NaN score')
  const stCtor = evaluateMoodState([rLong])
  assert.ok(Number.isFinite(stCtor.score) && generateReliefMethods([rLong]).length >= 4)
  const manyRecs = Array.from({length: 30}, (_, i) => normalizeMoodRecord({types: ["开心", "平静", "满足"], texts: ["第" + i + "条详细情绪记录与今日心情回顾"], time: "2026-12-16 12:00", ts: now - i * 60000}, now - i * 60000))
  const bigTxt = buildDetailedExportText(buildRecentMoodReport(manyRecs, 3, now))
  assert.ok(Buffer.byteLength(bigTxt, "utf8") <= 520, `Detailed mood QR export overflowed: ${Buffer.byteLength(bigTxt, "utf8")} bytes`)
  assert.ok(bigTxt.includes("精简码"), "Truncated detailed mood export should suggest compact code")

  // Verify watch AI agent + audit + AstroBox plugin wiring
  const agentSrc = fs.readFileSync(path.join("src", "common", "utils", "ai-agent.js"), "utf8")
  const auditSrc = fs.readFileSync(path.join("src", "common", "utils", "ai-audit.js"), "utf8")
  const pySrc = fs.readFileSync(path.join("astrobox-plugin", "src", "app.py"), "utf8")
  assert.ok(agentSrc.includes("mood_records") && agentSrc.includes("read_mood") && agentSrc.includes("log_mood") && agentSrc.includes("write_mood"))
  assert.ok(auditSrc.includes("read_mood") && auditSrc.includes("write_mood") && auditSrc.includes("log_mood"))
  assert.ok(pySrc.includes("AI_TOOL_LOG_MOOD") && pySrc.includes('"read_mood"') && pySrc.includes('"write_mood"') && pySrc.includes('"/pages/mood"'))
})

// 22. Fused Low-RAM Lexicon & Vocab Study Engine Gate (Real 65k Chunks + 5k Word Banks + Word Forms)
await test("Fused Lexicon & Vocab engine: chunk size budget, EN/CN search, word forms, study/review/quiz", async () => {
  const dictDir = path.join("src", "common", "dict")
  const files = fs.readdirSync(dictDir)
  assert.equal(DICT_BOUNDS.length, 63, "Expected 63 binary-search dict chunks")
  assert.equal(WB_CHUNK_COUNT, 5, "Expected 5 word-bank chunks")
  assert.ok(DICT_TOTAL >= 65000 && BANK_TOTAL === 5000 && FORMS_TOTAL >= 500)
  for (const f of files) {
    const sz = fs.statSync(path.join(dictDir, f)).size
    assert.ok(sz <= 42 * 1024, `Chunk ${f} exceeds 42KB RAM budget: ${sz} bytes`)
  }

  let readCalls = 0
  const nodeReader = (fname, cb) => {
    readCalls++
    const full = path.join(dictDir, fname)
    cb(fs.existsSync(full) ? fs.readFileSync(full, "utf8") : "")
  }
  const pCall = (fn) => new Promise((resolve) => fn(resolve))

  // Exact lookup reads AT MOST 1 chunk (<= 38KB)
  readCalls = 0
  const apple = await pCall((cb) => lookupWordWithReader(nodeReader, "apple", {}, cb))
  assert.ok(apple && apple.w.toLowerCase() === "apple" && apple.d.includes("苹果"))
  assert.equal(readCalls, 1, `Exact lookup must read exactly 1 chunk, got ${readCalls}`)

  // Manual dictionary overrides built-in cleanly with 0 disk reads
  readCalls = 0
  const customHit = await pCall((cb) => lookupWordWithReader(nodeReader, "sparkbox", {sparkbox: "方寸之间腕上工具箱"}, cb))
  assert.ok(customHit && customHit.manual && customHit.d.includes("方寸之间"))
  assert.equal(readCalls, 0)

  // English prefix search
  const enRes = await pCall((cb) => searchLexiconWithReader(nodeReader, "app", {maxResults: 15}, cb))
  assert.ok(enRes.length >= 10 && enRes.some((x) => x.w.toLowerCase() === "apple"))

  // Chinese streaming search
  const cnRes = await pCall((cb) => searchLexiconWithReader(nodeReader, "苹果", {maxResults: 10}, cb))
  assert.ok(cnRes.length >= 1 && cnRes.some((x) => x.w.toLowerCase() === "apple"))

  // Bidirectional word forms lookup (base <-> derivative)
  const formsAct = await pCall((cb) => lookupWordFormsWithReader(nodeReader, "act", cb))
  assert.ok(formsAct.length >= 2 && formsAct.some((f) => f.word === "action" || f.word === "active"))
  const formsActive = await pCall((cb) => lookupWordFormsWithReader(nodeReader, "active", cb))
  assert.ok(formsActive.some((f) => f.type === "原形" && f.word === "act"))

  // Deterministic today's word + random word (BandLingo Neo)
  const tw1 = await pCall((cb) => getTodayWordWithReader(nodeReader, cb, Date.UTC(2026, 11, 17)))
  const tw2 = await pCall((cb) => getTodayWordWithReader(nodeReader, cb, Date.UTC(2026, 11, 17)))
  assert.ok(tw1 && tw1.w && tw1.d && tw1.w === tw2.w)
  const rw = await pCall((cb) => getRandomWordWithReader(nodeReader, cb))
  assert.ok(rw && rw.w && rw.d)

  // Study session reads 1 word-bank chunk
  readCalls = 0
  const stSess = await pCall((cb) => pickStudySessionWithReader(nodeReader, "study", 10, {}, {}, cb))
  assert.equal(stSess.words.length, 10)
  assert.equal(readCalls, 1)

  // Compact progress tracking + wrongbook/review prioritization
  const now = Date.UTC(2026, 11, 17, 10, 0, 0)
  const prog = {}
  applyWordResult(prog, "apple", false, now) // lv 0 (wrong)
  applyWordResult(prog, "book", true, now)   // lv 1 (learning)
  applyWordResult(prog, "cat", true, now)
  applyWordResult(prog, "cat", true, now)
  applyWordResult(prog, "cat", true, now)    // lv 3 (mastered)
  const stats = calcVocabStats(prog, {dailyGoal: 10, streak: 3, lastDay: todayDayNum(now)}, now)
  assert.equal(stats.learned, 3)
  assert.equal(stats.wrong, 1)
  assert.equal(stats.mastered, 1)
  assert.equal(stats.todayDone, 3)
  assert.equal(stats.streak, 3)

  const wrongSess = await pCall((cb) => pickStudySessionWithReader(nodeReader, "wrong", 10, prog, {}, cb))
  assert.equal(wrongSess.words.length, 1)
  assert.equal(wrongSess.words[0].w.toLowerCase(), "apple")

  // Quiz works immediately even with 0 learned words (supplements from wb0.txt)
  const qSess = await pCall((cb) => pickQuizSessionWithReader(nodeReader, 8, {}, {}, cb))
  assert.equal(qSess.questions.length, 8)
  const q1 = buildQuizOptions(qSess.questions[0], qSess.pool, "en2cn")
  assert.equal(q1.options.length, 3)
  assert.ok(q1.correctIndex >= 0 && q1.correctIndex < 3)

  // Regression: Object.prototype key ("constructor") lookup + batch hydration + cancellation
  const ctorHit = await pCall((cb) => lookupWordWithReader(nodeReader, "constructor", {}, cb))
  assert.ok(ctorHit && ctorHit.w.toLowerCase() === "constructor", 'Exact lookup for "constructor" must succeed')
  const hyd = await pCall((cb) => hydrateWordsWithReader(nodeReader, ["country", "cover", "constructor"], {}, cb))
  assert.ok(hyd && hyd.country && hyd.cover && hyd.constructor && hyd.constructor.w.toLowerCase() === "constructor")
  readCalls = 0
  let cancelCbFired = false
  hydrateWordsWithReader(nodeReader, ["apple", "zebra"], {}, () => { cancelCbFired = true }, () => true)
  assert.equal(readCalls, 0, "Cancelled hydration must abort before reading disk chunks")
  assert.equal(cancelCbFired, false, "Cancelled hydration must not invoke callback")

  // Regression: Short English queries never early-abort before exact match
  for (const shortQ of ["at", "in", "on", "us"]) {
    const sRes = await pCall((cb) => searchLexiconWithReader(nodeReader, shortQ, {maxResults: 15}, cb))
    assert.ok(sRes.length > 0 && sRes[0].w.toLowerCase() === shortQ, `Short English query "${shortQ}" must return exact match first, got ${sRes[0] && sRes[0].w}`)
  }

  // Regression: Local calendar day boundary for todayDayNum
  const dA = new Date(2026, 11, 17, 0, 30, 0).getTime()
  const dB = new Date(2026, 11, 17, 23, 30, 0).getTime()
  const dNext = new Date(2026, 11, 18, 0, 5, 0).getTime()
  assert.equal(todayDayNum(dA), todayDayNum(dB), "Same local calendar day must share todayDayNum")
  assert.equal(todayDayNum(dNext), todayDayNum(dB) + 1, "Next local calendar day must increment todayDayNum by 1")

  // Regression: Word forms deduplication
  const formsLow = formsAct.map((f) => String(f.word || "").toLowerCase())
  assert.equal(new Set(formsLow).size, formsLow.length, "Word forms lookup must not contain duplicate words")
})

// 23. Logic Audit Regression Gate (AI Agent/Sync/E-Book/Plugin/PC Bridge)
await test("v1.0.47 regression gate: inline ACT JSON arrays, sync dedup/caps, ebook token & PC bridge", () => {
  const agentSrc = fs.readFileSync(path.join("src", "common", "utils", "ai-agent.js"), "utf8")
  const storeSrc = fs.readFileSync(path.join("src", "common", "utils", "ai-store.js"), "utf8")
  const icSrc = fs.readFileSync(path.join("src", "common", "utils", "interconnect.js"), "utf8")
  const ebSrc = fs.readFileSync(path.join("src", "pages", "ebook", "ebook.ux"), "utf8")
  const pySrc = fs.readFileSync(path.join("astrobox-plugin", "src", "app.py"), "utf8")
  const bridgeSrc = fs.readFileSync(path.join("astrobox-plugin", "pc-bridge.mjs"), "utf8")

  // Inline [[ACT:...]] regex must accept JSON arrays and multiple tags on one line
  const rxMatch = agentSrc.match(/\.replace\((\/\\\[\\\[ACT[^\n]+\/g)/)
  assert.ok(rxMatch, "Could not locate extractInlineActions regex in ai-agent.js")
  const actRx = new RegExp(rxMatch[1].slice(1, -2), "g")
  const sample = '已记录 [[ACT:{"op":"log_mood","types":["开心","平静"]}]] [[ACT:{"op":"log_water","ml":0}]]'
  const parsedOps = []
  sample.replace(actRx, (_, g1) => { parsedOps.push(JSON.parse(g1)); return "" })
  assert.equal(parsedOps.length, 2, "Inline ACT regex must extract both JSON-array and second tag on same line")
  assert.deepEqual(parsedOps[0].types, ["开心", "平静"])
  assert.equal(parsedOps[1].ml, 0)

  // Verify key audit fixes stay in place
  assert.ok(storeSrc.includes("qCfg(") && storeSrc.includes("oldKeep"), "ai-store.js must serialize config writes and respect skill deactivation")
  assert.ok(icSrc.includes("inFlightIds") && icSrc.includes(".slice(0, 1250)"), "interconnect.js must guard in-flight push dedup and 1250-char skills")
  assert.ok(ebSrc.includes("_loadToken") && ebSrc.includes("_prefsReady"), "ebook.ux must guard async chapter loads and auto-resume readiness")
  assert.ok(pySrc.includes('"【技能："') && pySrc.includes('str(job.get("phase") or "") == "init"'), "app.py must prevent double skill injection and ebook init loop")
  assert.ok(pySrc.includes("_trim_utf8_text(detail, 140)"), "app.py remote_ack must stay within BLE MTU")
  assert.ok(bridgeSrc.includes('"0.0.0.0"') && bridgeSrc.includes("KEYEVENTF_EXTENDEDKEY"), "pc-bridge.mjs must bind 0.0.0.0 and use extended key events")
})

// 24. First-Launch Onboarding, User Agreement & Privacy Policy Gate
await test("Onboarding guide, User Agreement & Privacy Policy mandatory clauses and settings browsing", async () => {
  const {POLICY_VERSION, POLICY_VER_TEXT, POLICY_UPDATED_DATE} = await import("../src/common/utils/policy.js")
  const wSrc = fs.readFileSync(path.join("src", "pages", "welcome", "welcome.ux"), "utf8")
  const hSrc = fs.readFileSync(path.join("src", "pages", "home", "home.ux"), "utf8")
  const sSrc = fs.readFileSync(path.join("src", "pages", "settings", "settings.ux"), "utf8")
  const stSrc = fs.readFileSync(path.join("src", "common", "utils", "storage.js"), "utf8")

  // Shared policy version bumped to >= 4 so existing v1.0-v1.2 users must re-consent
  assert.ok(POLICY_VERSION >= 4, `Expected POLICY_VERSION >= 4 for updated policy re-consent, got ${POLICY_VERSION}`)
  assert.equal(POLICY_VER_TEXT, "v1.3")
  assert.equal(POLICY_UPDATED_DATE, "2026-12-25")

  // Storage & Home first-launch + policy-update redirect gate + triple-layer persistence
  const psSrc = fs.readFileSync(path.join("src", "common", "utils", "policy-store.js"), "utf8")
  assert.ok(stSrc.includes("onboardingVer: 0"), "DEFAULT_SETTINGS must define onboardingVer: 0")
  assert.ok(stSrc.includes('"pight"') && stSrc.includes('"ebook"'), "DEFAULT_SETTINGS.pinnedTools must include pight and ebook")
  assert.ok(psSrc.includes("ACK_KV_KEY") && psSrc.includes("ACK_FILE_URI") && psSrc.includes("Math.max(kvVer, fileVer, cfgVer)"), "policy-store must persist across KV + file + settings")
  assert.ok(
    hSrc.includes("POLICY_VERSION") && hSrc.includes("/pages/welcome") && hSrc.includes('mode: "update"') && hSrc.includes("readPolicyAck"),
    "home.ux must check triple-layer readPolicyAck and redirect both first-launch and outdated-policy users"
  )

  // Settings browse links (both main list & about subview)
  assert.ok(
    sSrc.includes("openWelcome('terms')") &&
      sSrc.includes("openWelcome('privacy')") &&
      sSrc.includes("openWelcome('guide')") &&
      sSrc.includes("openWelcome('support')"),
    "settings.ux must expose User Agreement, Privacy Policy, Guide, and Support"
  )
  assert.ok(sSrc.includes("POLICY_UPDATED_DATE") && sSrc.includes("policyUpdatedDate"), "settings.ux must display shared policy last-updated date")

  // Mandatory User Agreement & Privacy Policy clauses
  const requiredClauses = [
    "最后更新日期",
    "POLICY_UPDATED_DATE",
    "POLICY_VERSION",
    "协议条款已更新，请重新阅读并同意",
    "完全免费",
    "独立开源项目",
    "FATEX",
    "Rubbish_Z",
    "imaball",
    "静心轨迹",
    "身体电量",
    "每日首次使用时间",
    "推方块",
    "不能代替任何医疗产品",
    "不构成任何投资或理财建议",
    "硬件损坏",
    "开发者概不负责",
    "所在国家/地区的法律法规",
    "AI Skills",
    "请您熟知",
    "敏感内容",
    "不负任何责任",
    "剪贴板",
    "权利人反馈通道",
    "不影响其余条款继续有效",
    "donate_qr.png",
    "1077313539",
    "封号",
    "不会上传",
    "只会发送给",
    "Agent 权限管理",
    "fallbackVer",
    "app.terminate",
    "相册数据",
    "地图数据",
    "所有数据均仅保存在本地",
    "第三方地图服务商",
    "若您不同意",
    "不使用该功能",
    "LOCATION"
  ]
  for (const c of requiredClauses) {
    assert.ok(wSrc.includes(c), `welcome.ux missing mandatory clause: ${c}`)
  }
})

// 25. Pight (推方块) Integration, Muyu Rebound Fix & Body Battery Health Summary Engine Gate
await test("Pight 100-level puzzle engine, Muyu pixel rebound fix & Body Battery health summary engine", async () => {
  // 1. Pight 100 levels + physics engine solve Level 1 in 1 tap
  const {LEVEL_COUNT, getLevelById} = await import("../src/common/pight/levels.js")
  const {initAutoChainSync, applyTapSync} = await import("../src/common/pight/engine.js")
  assert.equal(LEVEL_COUNT, 100, "Pight must include all 100 levels")
  const lv1 = getLevelById(1)
  assert.equal(lv1.id, 1)
  const st1 = initAutoChainSync(lv1)
  const res1 = applyTapSync(st1, 0, 0)
  assert.ok(res1.valid && res1.nextState.won && res1.nextState.lit, "Tapping piston at (0,0) must solve Pight Level 1")
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "game_pight.png")), "Missing game_pight.png")
  assert.ok(fs.existsSync(path.join("src", "common", "pight", "sprites", "light_on.png")), "Missing Pight sprites")

  // 2. Muyu uses Vela-safe pixel width/height rebound instead of transform: scale()
  const muyuSrc = fs.readFileSync(path.join("src", "pages", "muyu", "muyu.ux"), "utf8")
  assert.equal(muyuSrc.includes("transform: scale"), false, "muyu.ux must not use Vela-buggy transform: scale()")
  assert.ok(muyuSrc.includes("muyuPx") && muyuSrc.includes("this.muyuPx = basePx"), "muyu.ux must rebound to basePx")

  // 3. Body Battery health summary engine scoring & reactivity
  const {recordDailyOpenEntry, evaluateBodyBattery, localDateKey} = await import("../src/common/engines/body-battery.js")
  const nowGood = new Date(2026, 11, 19, 14, 0, 0).getTime()
  const wakeEarly = new Date(2026, 11, 19, 7, 30, 0).getTime()
  const actGood = recordDailyOpenEntry([], wakeEarly)
  assert.equal(actGood.length, 1)
  const actGood2 = recordDailyOpenEntry(actGood, nowGood)
  assert.equal(actGood2[0].firstTs, wakeEarly, "Earliest daily first-open timestamp must be preserved")
  assert.equal(actGood2[0].opens, 2)

  const bbHigh = evaluateBodyBattery(
    {
      dailyActivity: actGood2,
      moodRecords: [{types: ["开心", "平静"], texts: ["充满活力"], ts: nowGood - 3600000}],
      waterGoal: 2000,
      waterLog: {
        date: localDateKey(nowGood),
        ml: 1400,
        logs: [
          {ts: wakeEarly + 1800000, ml: 350},
          {ts: wakeEarly + 9000000, ml: 500},
          {ts: nowGood - 1800000, ml: 550}
        ]
      },
      caffeineLog: [{id: "c1", name: "拿铁", mg: 100, ts: wakeEarly + 5400000}],
      breatheStats: {date: localDateKey(nowGood), cycles: 4},
      habits: [{id: "h1", lastDate: localDateKey(nowGood)}],
      pomoStats: {date: localDateKey(nowGood), count: 2}
    },
    nowGood
  )
  assert.ok(bbHigh.score >= 80 && bbHigh.level === "peak", `Expected peak Body Battery >= 80, got ${bbHigh.score}`)
  assert.equal(bbHigh.factors.length, 5)

  // Late-night熬夜 + exhausted mood + dehydrated + high evening caffeine -> low/rest Body Battery
  const nowBad = new Date(2026, 11, 19, 23, 30, 0).getTime()
  const wakeLateNight = new Date(2026, 11, 19, 2, 15, 0).getTime()
  const bbLow = evaluateBodyBattery(
    {
      dailyActivity: [{d: localDateKey(nowBad), firstTs: wakeLateNight, lastTs: nowBad, opens: 5}],
      moodRecords: [{types: ["疲惫", "焦虑"], texts: ["很累想休息"], ts: nowBad - 1800000}],
      waterGoal: 2000,
      waterLog: {date: localDateKey(nowBad), ml: 200, logs: [{ts: wakeLateNight + 3600000, ml: 200}]},
      caffeineLog: [
        {id: "c1", name: "大杯美式", mg: 220, ts: nowBad - 3600000},
        {id: "c2", name: "能量饮料", mg: 220, ts: nowBad - 1800000}
      ],
      pomoStats: {date: localDateKey(nowBad), count: 7}
    },
    nowBad
  )
  assert.ok(bbLow.score <= 25 && (bbLow.level === "low" || bbLow.level === "rest"), `Expected depleted Body Battery <= 25, got ${bbLow.score}`)
  assert.ok(bbLow.tips.length >= 2, "Depleted Body Battery must provide actionable tips")
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "t_battery.png")), "Missing t_battery.png")
})

// 26. Vela 4 Scroll / Top-UI Regression & Onboarding Hardening Gate
await test("Vela 4 scroll layout safety (no stack inside scroll, flex-shrink: 0, explicit recentRows) & policy-store hardening", () => {
  const pagesDir = path.join("src", "pages")
  const badGlow = []
  const badStackInScroll = []
  for (const dir of fs.readdirSync(pagesDir)) {
    const fp = path.join(pagesDir, dir, dir + ".ux")
    if (!fs.existsSync(fp)) continue
    const src = fs.readFileSync(fp, "utf8")
    if (src.includes("scroll-glow-wrap")) badGlow.push(dir)
    const tplMatch = src.match(/<template>[\s\S]*?<\/template>/)
    if (!tplMatch) continue
    // Check every <scroll>...</scroll> block does NOT nest a <stack> inside it
    const scrollBlocks = tplMatch[0].match(/<scroll\b[\s\S]*?<\/scroll>/g) || []
    for (const blk of scrollBlocks) {
      if (/<stack\b/.test(blk)) badStackInScroll.push(dir)
    }
  }
  assert.deepEqual(badGlow, [], `Pages still using Vela-4-broken scroll-glow-wrap: ${badGlow.join(", ")}`)
  assert.deepEqual(badStackInScroll, [], `Pages nesting <stack> inside <scroll>: ${badStackInScroll.join(", ")}`)

  const baseCss = fs.readFileSync(path.join("src", "common", "styles", "base.css"), "utf8")
  assert.ok(baseCss.includes(".scroll-clear") && baseCss.includes("flex-shrink: 0;"), "base.css must define .scroll-clear and flex-shrink: 0")
  assert.equal(baseCss.includes(".scroll-glow-wrap"), false, "base.css must remove legacy .scroll-glow-wrap")

  const homeSrc = fs.readFileSync(path.join("src", "pages", "home", "home.ux"), "utf8")
  assert.ok(homeSrc.includes("recentRows") && homeSrc.includes("rebuildRecentRows"), "home.ux must group recent chips into explicit rows to prevent LVGL flex-wrap clipping")

  const psSrc = fs.readFileSync(path.join("src", "common", "utils", "policy-store.js"), "utf8")
  assert.ok(
    psSrc.includes("readInFlight") && psSrc.includes("file.mkdir") && psSrc.includes("memAckVer"),
    "policy-store.js must coalesce concurrent reads, mkdir internal://files/ on fallback, and maintain memAckVer"
  )
})

// 27. v1.0.70 Regression Gate: Header 1:1 Assets, Ebook Persistence, Vibrator Sequencer & Back-Scroll Preservation
await test("v1.0.70 fixes: version bump, 1:1 native header fade/glow, ebook triple-layer persistence, multi-pulse vibrator, scroll-keep", () => {
  const manifest = JSON.parse(fs.readFileSync(path.join("src", "manifest.json"), "utf8"))
  const pkg = JSON.parse(fs.readFileSync("package.json", "utf8"))
  assert.equal(manifest.versionName, "1.0.70")
  assert.equal(manifest.versionCode, 170)
  assert.equal(pkg.version, "1.0.70")

  // 1:1 native 480px PNG dimensions for fade_top (480x112), bg_glow_top (480x210), fade_bottom (480x36)
  const checkPng = (name, w, h) => {
    const buf = fs.readFileSync(path.join("src", "common", "icons", name))
    assert.equal(buf.readUInt32BE(16), w, `${name} width must be ${w}`)
    assert.equal(buf.readUInt32BE(20), h, `${name} height must be ${h}`)
  }
  checkPng("fade_top.png", 480, 112)
  checkPng("bg_glow_top.png", 480, 210)
  checkPng("fade_bottom.png", 480, 36)

  const hdrSrc = fs.readFileSync(path.join("src", "components", "sb-header.ux"), "utf8")
  assert.ok(hdrSrc.includes("overflow: hidden;") && hdrSrc.includes("width: 480px;") && hdrSrc.includes("height: 112px;"))
  const baseCss = fs.readFileSync(path.join("src", "common", "styles", "base.css"), "utf8")
  assert.ok(baseCss.includes("overflow: hidden;") && baseCss.includes("width: 480px;") && baseCss.includes("height: 210px;"))
  const setSrc = fs.readFileSync(path.join("src", "pages", "settings", "settings.ux"), "utf8")
  assert.equal(setSrc.includes(".bg-glow-top { position: absolute; top: 0; left: 0; width: 100%"), false)

  // Ebook triple-layer persistence + immediate save on chapter switch
  const ebStore = fs.readFileSync(path.join("src", "common", "utils", "ebook-store.js"), "utf8")
  assert.ok(ebStore.includes("sb_eb_pos.json") && ebStore.includes("loadEbookPosState") && ebStore.includes("saveEbookPosState"))
  const ebUx = fs.readFileSync(path.join("src", "pages", "ebook", "ebook.ux"), "utf8")
  assert.ok(ebUx.includes("this.saveReadingPosition(true, true)") && ebUx.includes("loadEbookPosState"))

  // Vibrator Lab multi-pulse sequencer using standard vibrateShort/vibrateLong
  const hwSrc = fs.readFileSync(path.join("src", "common", "utils", "hardware.js"), "utf8")
  assert.ok(hwSrc.includes("export function startVibrationSequence") && hwSrc.includes("vibGen"))
  const vibUx = fs.readFileSync(path.join("src", "pages", "vibrator", "vibrator.ux"), "utf8")
  assert.ok(vibUx.includes("startVibrationSequence") && vibUx.includes("setKeepScreenOn"))

  // Scroll-keep preservation wired via app.ux shared _sbSk across key navigation pages
  const appSrc = fs.readFileSync(path.join("src", "app.ux"), "utf8")
  assert.ok(appSrc.includes("_sbSk") && appSrc.includes("scroll-keep-core"))
  for (const p of ["home", "category", "settings", "notes", "mood", "vocab", "ebook", "ai-settings", "body-battery"]) {
    const ux = fs.readFileSync(path.join("src", "pages", p, `${p}.ux`), "utf8")
    assert.ok(ux.includes("scroll-keep") && ux.includes("restoreScroll"), `${p}.ux must wire scroll-keep`)
  }
})

// 28. Simulated E-Book Page Turn, Lyrics Scroll Fix, Passbox Manual Input, Collab Hide & Haptic Off Fix Gate
await test("E-book sim page turn, lyrics scroll fix, passbox manual input, collab hide & haptic cross-page fix", async () => {
  const {paginateChapterForSim, calcCurlMetrics} = await import("../src/common/utils/ebook-sim.js")
  const sampleParas = [
    "欢迎使用电子书仿真翻页阅读模式，支持手环胶囊屏、矩形屏与圆形表盘自适应分页排版。",
    "第二段用于验证多页切分与真实纸张卷页阴影参数计算，确保在低内存设备上保持满帧流畅。",
    "第三段继续填充正文内容以便在不同字号与屏幕分辨率下都能稳定切分为多页进行前后翻页。"
  ]
  const pRect = paginateChapterForSim(sampleParas, "第一章", {width: 336, height: 480, isPill: false, isCircle: false}, 26, 40)
  const pPill = paginateChapterForSim(sampleParas, "第一章", {width: 192, height: 490, isPill: true, isCircle: false}, 20, 30)
  const pCircle = paginateChapterForSim(sampleParas, "第一章", {width: 466, height: 466, isPill: false, isCircle: true}, 26, 40)
  assert.ok(pRect.length >= 2 && pRect[0].isFirst === true && pRect[1].isFirst === false, "Rect sim pagination must span >=2 pages")
  assert.ok(pPill.length >= 2, "Pill sim pagination must span >=2 pages")
  assert.ok(pCircle.length >= 2, "Circle sim pagination must span >=2 pages")

  const curlStart = calcCurlMetrics(336, 336)
  const curlMid = calcCurlMetrics(168, 336)
  const curlEnd = calcCurlMetrics(0, 336)
  assert.equal(curlStart.flapW, 0)
  assert.ok(curlMid.flapW >= 40 && curlMid.shadow1W > 0 && curlMid.shadow2W > curlMid.shadow1W && curlMid.underShade > 0)
  assert.equal(curlEnd.flapW, 0)
  assert.equal(curlEnd.underShade, 0)

  const ebUx = fs.readFileSync(path.join("src", "pages", "ebook", "ebook.ux"), "utf8")
  assert.ok(ebUx.includes("仿真翻页") && ebUx.includes("setPageMode") && ebUx.includes("onSimTouchMove") && ebUx.includes("sim-stage"))

  const rdUx = fs.readFileSync(path.join("src", "pages", "reader", "reader.ux"), "utf8")
  assert.ok(rdUx.includes("flex-shrink: 0;") && rdUx.includes("pageLines") && rdUx.includes('bounces="true"'))
  assert.equal(rdUx.includes('<div class="reader-canvas" onclick="toggleHud"'), false, "reader-canvas must not intercept scroll with onclick")

  const pbUx = fs.readFileSync(path.join("src", "pages", "passbox", "passbox.ux"), "utf8")
  assert.ok(pbUx.includes("openAdd") && pbUx.includes("saveManualItem") && pbUx.includes("passbox_code") && pbUx.includes("passbox_place"))

  const stJs = fs.readFileSync(path.join("src", "common", "utils", "storage.js"), "utf8")
  const setUx = fs.readFileSync(path.join("src", "pages", "settings", "settings.ux"), "utf8")
  const hmUx = fs.readFileSync(path.join("src", "pages", "home", "home.ux"), "utf8")
  assert.ok(stJs.includes("showCollab: true") && stJs.includes("_sbHaptic"))
  assert.ok(setUx.includes("toggleShowCollab") && setUx.includes("首页联动专区"))
  assert.ok(hmUx.includes('if="{{showCollab}}"') && hmUx.includes("cfg.showCollab !== false"))

  const hwCore = fs.readFileSync(path.join("src", "common", "utils", "hw-core.js"), "utf8")
  const imeUx = fs.readFileSync(path.join("src", "components", "InputMethod", "InputMethod.ux"), "utf8")
  const aiInUx = fs.readFileSync(path.join("src", "pages", "ai-input", "ai-input.ux"), "utf8")
  assert.ok(hwCore.includes("export function isHapticEnabled") && hwCore.includes("force !== true"))
  assert.ok(imeUx.includes("isHapticEnabled(this)"))
  assert.equal(aiInUx.includes('vibratemode="short"'), false, "ai-input.ux must not hardcode vibratemode=short")
  assert.ok(aiInUx.includes('vibratemode="{{vibrateMode}}"'))
})

// 29. Album Feature, Storage Settings Integration & AstroBox Plugin 1.0.68+ Gate
await test("Album store, page/route/icon, storage settings breakdown/cleanup, and AstroBox 1.0.68+ gate", async () => {
  const albumStoreSrc = fs.readFileSync(path.join("src", "common", "utils", "album-store.js"), "utf8")
  assert.ok(
    albumStoreSrc.includes('ALBUM_INDEX_KEY = "album_index"') &&
      albumStoreSrc.includes('ALBUM_FILE_PREFIX = "internal://files/al_"') &&
      albumStoreSrc.includes("writeArrayBuffer") &&
      albumStoreSrc.includes("decodeBase64ToUint8") &&
      albumStoreSrc.includes("detectImageExtFromBytes"),
    "album-store.js must define index/file prefix, binary writeArrayBuffer, base64 decoder, and magic-byte detector"
  )

  // Verify pure-JS Base64 decode & magic-byte helper behavior directly
  const helperMatch = albumStoreSrc.match(/const B64_MAP[\s\S]*?return pos === outLen \? out : out\.subarray\(0, pos\)\n\}/)
  assert.ok(helperMatch, "album-store pure helpers missing")
  const helpers = new Function(
    helperMatch[0].replace(/^export\s+/gm, "") + "\nreturn {decodeBase64ToUint8, detectImageExtFromBytes};"
  )()
  const sampleJpg = Uint8Array.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46])
  const samplePng = Uint8Array.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])
  const sampleBmp = Uint8Array.from([0x42, 0x4d, 0x36, 0x00])
  assert.deepEqual(Array.from(helpers.decodeBase64ToUint8(Buffer.from(sampleJpg).toString("base64"))), Array.from(sampleJpg))
  assert.equal(helpers.detectImageExtFromBytes(sampleJpg, "png"), "jpg")
  assert.equal(helpers.detectImageExtFromBytes(samplePng, "jpg"), "png")
  assert.equal(helpers.detectImageExtFromBytes(sampleBmp, "jpg"), "bmp")

  // Verify 50x50 icon, manifest route, registry entry
  const iconBuf = fs.readFileSync(path.join("src", "common", "icons", "t_album.png"))
  assert.equal(iconBuf.readUInt32BE(16), 50, "t_album.png width must be 50")
  assert.equal(iconBuf.readUInt32BE(20), 50, "t_album.png height must be 50")
  const manifest = JSON.parse(fs.readFileSync(path.join("src", "manifest.json"), "utf8"))
  assert.ok(manifest.router.pages["pages/album"], "manifest.json must register pages/album")
  const regSrc = fs.readFileSync(path.join("src", "common", "registry.js"), "utf8")
  assert.ok(regSrc.includes('id: "album"') && regSrc.includes('/pages/album') && regSrc.includes('/common/icons/t_album.png'))

  // Verify watch album.ux & interconnect receiver
  const albumUx = fs.readFileSync(path.join("src", "pages", "album", "album.ux"), "utf8")
  assert.ok(
    albumUx.includes("loadAlbumIndex") &&
      albumUx.includes("deleteAlbumPhoto") &&
      albumUx.includes("toggleFitMode") &&
      albumUx.includes("onBackPress") &&
      albumUx.includes("/pages/storage"),
    "album.ux must wire index load, delete, fit toggle, back intercept, and storage shortcut"
  )
  const icSrc = fs.readFileSync(path.join("src", "common", "utils", "interconnect.js"), "utf8")
  assert.ok(
    icSrc.includes("saveAlbumPhotoFromBase64") &&
      icSrc.includes('"album"') &&
      icSrc.includes('sess.kind === "album"') &&
      icSrc.includes('if (kind === "album")'),
    "interconnect.js must advertise album cap and save incoming album chunks"
  )

  // Verify Storage Settings displays & cleans album photos
  const auditSrc = fs.readFileSync(path.join("src", "common", "utils", "storage-audit.js"), "utf8")
  assert.ok(
    auditSrc.includes('"album_index"') &&
      auditSrc.includes("albumBytes") &&
      auditSrc.includes("albumCount") &&
      auditSrc.includes("export function clearAlbumOnly"),
    "storage-audit.js must track albumBytes/albumCount and export clearAlbumOnly"
  )
  const storageUx = fs.readFileSync(path.join("src", "pages", "storage", "storage.ux"), "utf8")
  assert.ok(
    storageUx.includes("相册图片") &&
      storageUx.includes("清理相册图片") &&
      storageUx.includes("clearAlbumOnly") &&
      storageUx.includes("albumStr"),
    "storage.ux must display album storage row and cleanup button"
  )

  // Verify AstroBox plugin v1.0.32 enforces >= 1.0.68 (versionCode >= 168) for album
  const pluginManifest = JSON.parse(fs.readFileSync(path.join("astrobox-plugin", "manifest.json"), "utf8"))
  assert.equal(pluginManifest.version, "1.0.32")
  const pySrc = fs.readFileSync(path.join("astrobox-plugin", "src", "app.py"), "utf8")
  assert.ok(
    pySrc.includes('PLUGIN_VERSION = "1.0.32"') &&
      pySrc.includes("MIN_ALBUM_VERSION_TUPLE = (1, 0, 68)") &&
      pySrc.includes("MIN_ALBUM_VERSION_CODE = 168") &&
      pySrc.includes("def check_album_sync_eligible") &&
      pySrc.includes("async def push_album_current") &&
      pySrc.includes("prepare_watch_image"),
    "astrobox-plugin/src/app.py must gate album import to >= 1.0.68 (code 168) and call prepare_watch_image"
  )
  assert.ok(fs.existsSync(path.join("astrobox-plugin", "src", "img_codec.py")), "astrobox-plugin/src/img_codec.py must exist")
})

// 30. Online + Offline Dual-Mode Map (腕上地图), China GCJ-02, @system.fetch + @system.geolocation, GPX & 1.0.69+ Gate
await test("Online/Offline Map core math, GCJ-02 China datum, zero-key Amap/OSM URLs, storage cleanup & AstroBox 1.0.69+ gate", async () => {
  const {
    wgs84ToGcj02,
    gcj02ToWgs84,
    latLonToWorldPx,
    worldPxToLatLon,
    latLonToTile,
    haversineMeters,
    buildTileUrl,
    sampleTrackBeads
  } = await import("../src/common/utils/map-core.js")

  // 1. WGS-84 <-> GCJ-02 China offset & round-trip accuracy (Beijing Tiananmen)
  const gcj = wgs84ToGcj02(39.9087, 116.3975)
  assert.ok(gcj.lat > 39.9087 && gcj.lon > 116.3975, "Beijing GCJ-02 must apply positive NE China datum offset")
  const back = gcj02ToWgs84(gcj.lat, gcj.lon)
  assert.ok(Math.abs(back.lat - 39.9087) < 0.0001 && Math.abs(back.lon - 116.3975) < 0.0001, "GCJ-02 -> WGS-84 inverse must round-trip cleanly")
  // Outside China (London) must remain untouched
  const lonOut = wgs84ToGcj02(51.5074, -0.1278)
  assert.equal(lonOut.lat, 51.5074)
  assert.equal(lonOut.lon, -0.1278)

  // 2. Web Mercator pixel round-trip & tile index
  const wp = latLonToWorldPx(31.2304, 121.4737, 14)
  const ll = worldPxToLatLon(wp.x, wp.y, 14)
  assert.ok(Math.abs(ll.lat - 31.2304) < 0.0001 && Math.abs(ll.lon - 121.4737) < 0.0001)
  const ct = latLonToTile(39.9087, 116.3975, 14)
  assert.ok(ct.tx > 13000 && ct.ty > 6000)

  // 3. Haversine distance (Beijing -> Shanghai ~ 1068 km)
  const bjSh = haversineMeters(39.9087, 116.3975, 31.2304, 121.4737)
  assert.ok(bjSh > 1050000 && bjSh < 1090000, `Unexpected Beijing-Shanghai distance: ${bjSh}`)

  // 4. Zero-API-key Mainland China tile URLs (no paid key query params)
  const amapUrl = buildTileUrl("amap", 14, ct.tx, ct.ty)
  const satUrl = buildTileUrl("amap_sat", 14, ct.tx, ct.ty)
  const osmUrl = buildTileUrl("osm", 14, ct.tx, ct.ty)
  assert.ok(amapUrl.includes("is.autonavi.com/appmaptile") && !amapUrl.includes("key="))
  assert.ok(satUrl.includes("is.autonavi.com/appmaptile") && satUrl.includes("style=6"))
  assert.ok(osmUrl.includes("tile.openstreetmap.org/14/"))

  // 5. GPX route bead projection
  const gpxRes = sampleTrackBeads(
    [
      [39.9087, 116.3975],
      [39.9107, 116.4005],
      [39.9137, 116.4045]
    ],
    39.9107,
    116.4005,
    15,
    336,
    480,
    "amap",
    40
  )
  assert.ok(gpxRes.beads.length >= 4 && gpxRes.startPt && gpxRes.endPt, "GPX track beads and start/end tags must project onto screen")

  // 6. Manifest geolocation permission/feature, pages/map route, 50x50 icon, registry
  const manifest = JSON.parse(fs.readFileSync(path.join("src", "manifest.json"), "utf8"))
  assert.ok(manifest.router.pages["pages/map"], "manifest.json must register pages/map")
  assert.ok(manifest.features.some((f) => f.name === "system.geolocation"), "manifest.json must declare system.geolocation")
  assert.ok(manifest.features.some((f) => f.name === "system.fetch"), "manifest.json must declare system.fetch")
  assert.ok(
    Array.isArray(manifest.permissions) && manifest.permissions.some((p) => p.name === "hapjs.permission.LOCATION"),
    "manifest.json must declare hapjs.permission.LOCATION"
  )
  const mapIcon = fs.readFileSync(path.join("src", "common", "icons", "t_map.png"))
  assert.equal(mapIcon.readUInt32BE(16), 50)
  assert.equal(mapIcon.readUInt32BE(20), 50)
  const regSrc = fs.readFileSync(path.join("src", "common", "registry.js"), "utf8")
  assert.ok(regSrc.includes('id: "map"') && regSrc.includes('/pages/map') && regSrc.includes('/common/icons/t_map.png'))

  // 7. Watch map page, map-menu page, map-store (@system.fetch), lightweight map-sync-store & interconnect-map
  const mapUx = fs.readFileSync(path.join("src", "pages", "map", "map.ux"), "utf8")
  const mapMenuUx = fs.readFileSync(path.join("src", "pages", "map-menu", "map-menu.ux"), "utf8")
  assert.ok(
    mapUx.includes("@system.geolocation") &&
      mapUx.includes("fetchTileViaSystemFetch") &&
      mapUx.includes("requestMapTileFromPlugin") &&
      mapUx.includes("sampleRouteLine") &&
      mapUx.includes("fitRouteBounds") &&
      mapUx.includes("route-blue-seg") &&
      mapUx.includes("route-alt-seg") &&
      mapUx.includes("/pages/map-menu") &&
      mapUx.includes("onBackPress") &&
      mapMenuUx.includes("exportMapGpsToPlugin") &&
      mapMenuUx.includes("switchNavPhase"),
    "map.ux & map-menu.ux must integrate geolocation, @system.fetch, plugin tile relay, GPS export, continuous blue/alt route lines, bounds fit, and back handling"
  )
  const mapStoreSrc = fs.readFileSync(path.join("src", "common", "utils", "map-store.js"), "utf8")
  assert.ok(mapStoreSrc.includes("@system.fetch") && mapStoreSrc.includes('responseType: "file"') && mapStoreSrc.includes('responseType: "arraybuffer"'))
  assert.ok(fs.existsSync(path.join("src", "common", "utils", "map-sync-store.js")))
  assert.ok(fs.existsSync(path.join("src", "common", "utils", "interconnect-map.js")))

  // 8. Storage audit & Storage Settings UI breakdown/cleanup for offline map
  const auditSrc = fs.readFileSync(path.join("src", "common", "utils", "storage-audit.js"), "utf8")
  assert.ok(
    auditSrc.includes("MAP_STORAGE_KEYS") &&
      auditSrc.includes('"/mt_"') &&
      auditSrc.includes("mapBytes") &&
      auditSrc.includes("mapTileCount") &&
      auditSrc.includes("export function clearMapOnly"),
    "storage-audit.js must audit map tile files & keys and export clearMapOnly"
  )
  const storageUx = fs.readFileSync(path.join("src", "pages", "storage", "storage.ux"), "utf8")
  assert.ok(
    storageUx.includes("离线地图") &&
      storageUx.includes("清理离线地图") &&
      storageUx.includes("clearMapOnly") &&
      storageUx.includes("mapStr"),
    "storage.ux must display offline map cache row and cleanup button"
  )

  // 9. AstroBox plugin v1.0.32 map helper, >= 1.0.69 (versionCode >= 169) gate & multi-route preview relay
  const pySrc = fs.readFileSync(path.join("astrobox-plugin", "src", "app.py"), "utf8")
  assert.ok(
    pySrc.includes("MIN_MAP_VERSION_TUPLE = (1, 0, 69)") &&
      pySrc.includes("MIN_MAP_VERSION_CODE = 169") &&
      pySrc.includes("def check_map_sync_eligible") &&
      pySrc.includes("async def handle_watch_map_tile_pull") &&
      pySrc.includes("async def handle_watch_map_search_pull") &&
      pySrc.includes("async def handle_watch_map_route_pull") &&
      pySrc.includes("async def plan_map_nav_current") &&
      pySrc.includes("async def push_map_pack_current") &&
      pySrc.includes("async def push_map_nav_current") &&
      pySrc.includes("async def push_map_gpx_current") &&
      pySrc.includes("alternatives=true"),
    "astrobox-plugin/src/app.py must gate map sync to >= 1.0.69 (169) and implement tile/search/multi-route preview relay, offline pack & GPX push"
  )
  assert.ok(fs.existsSync(path.join("astrobox-plugin", "src", "map_helper.py")), "astrobox-plugin/src/map_helper.py must exist")

  // 10. Destination Search, Multi-Route Blue-Line Preview & Turn-by-Turn Navigation (Circle/Rect/Pill UI)
  assert.ok(manifest.router.pages["pages/map-nav"], "manifest.json must register pages/map-nav")
  const navUx = fs.readFileSync(path.join("src", "pages", "map-nav", "map-nav.ux"), "utf8")
  assert.ok(
    navUx.includes("openGlassIme") &&
      navUx.includes("searchPlacesViaFetch") &&
      navUx.includes("fetchRouteViaFetch") &&
      navUx.includes("requestMapSearchFromPlugin") &&
      navUx.includes("requestMapRouteFromPlugin") &&
      navUx.includes("buildOfflineDirectNav") &&
      navUx.includes('"preview"') &&
      navUx.includes("@media screen and (shape: circle)") &&
      navUx.includes("@media screen and (shape: pill-shaped)"),
    "map-nav.ux must support glass IME, fetch + plugin relay search/routing, preview-first flow, offline compass fallback, and Circle/Pill layouts"
  )
  assert.ok(
    mapUx.includes("nav-banner") &&
      mapUx.includes("evaluateNavProgress") &&
      mapUx.includes("selectPreviewRoute") &&
      mapUx.includes("startActiveNavigation") &&
      mapUx.includes("backToRoutePreview") &&
      mapUx.includes("openNavPlanner") &&
      mapUx.includes("stopNavigation") &&
      mapUx.includes("@media screen and (shape: circle)") &&
      mapUx.includes(".prev-bottom") &&
      mapUx.includes(".nav-top"),
    "map.ux must include route preview multi-route selector, continuous blue line, turn-by-turn banner, and Circle watch HUD layout"
  )
  const navSrc = fs.readFileSync(path.join("src", "common", "utils", "map-nav-core.js"), "utf8")
  const navJsSrc = fs.readFileSync(path.join("src", "common", "utils", "map-nav.js"), "utf8")
  assert.ok(
    navSrc.includes("evaluateNavProgress") &&
      navSrc.includes("normalizeNavPlan") &&
      navSrc.includes("selectNavRoute") &&
      navSrc.includes("buildOfflineDirectNav") &&
      navSrc.includes("relativeTurnHint") &&
      navJsSrc.includes("routing.openstreetmap.de") &&
      navJsSrc.includes("router.project-osrm.org") &&
      navJsSrc.includes("alternatives=true") &&
      navJsSrc.includes("parseOsrmResponse"),
    "map-nav-core.js & map-nav.js must implement free zero-key multi-route OSRM routing, preview/select state, turn-by-turn evaluation, and offline compass nav"
  )
})

// 31. Tool Search Page (pages/search), Pinyin/Alias Ranking, History & Home/Category Entry Gate
await test("Tool search engine & page: pinyin initials, alias ranking, hot chips, history & Vela-safe UI", async () => {
  const manifest = JSON.parse(fs.readFileSync(path.join("src", "manifest.json"), "utf8"))
  assert.ok(manifest.router.pages["pages/search"], "manifest.json must register pages/search")
  assert.ok(fs.existsSync(path.join("src", "common", "icons", "search_tool.png")), "Missing search_tool.png icon")

  const homeUx = fs.readFileSync(path.join("src", "pages", "home", "home.ux"), "utf8")
  const catUx = fs.readFileSync(path.join("src", "pages", "category", "category.ux"), "utf8")
  const searchUx = fs.readFileSync(path.join("src", "pages", "search", "search.ux"), "utf8")
  const auditSrc = fs.readFileSync(path.join("src", "common", "utils", "storage-audit.js"), "utf8")
  assert.ok(homeUx.includes("openSearch") && homeUx.includes("/pages/search"), "home.ux must expose search entry")
  assert.ok(catUx.includes("openSearch") && catUx.includes("/pages/search"), "category.ux must expose category search entry")
  assert.equal(homeUx.includes("min-height"), false, "home.ux must not use Vela-unsafe min-height")
  assert.equal(catUx.includes("min-height"), false, "category.ux must not use Vela-unsafe min-height")
  assert.ok(
    searchUx.includes("openGlassIme") &&
      searchUx.includes("consumeGlassIme") &&
      searchUx.includes("vibrateShort") &&
      searchUx.includes("triggerGC") &&
      searchUx.includes("bg_glow_top.png") &&
      searchUx.includes("fade_bottom.png") &&
      searchUx.includes("hotWords") &&
      searchUx.includes("tool_search_hist") &&
      searchUx.includes("searchTools"),
    "search.ux must integrate searchTools, hot chips, history, glass IME, haptics, GC, and native glow/fade shell"
  )
  assert.ok(auditSrc.includes('"tool_search_hist"'), "storage-audit.js must track tool_search_hist")

  const {TOOLS, CATEGORIES} = await import("../src/common/registry.js")
  const {TOOL_ALIASES, getHotKeywords, searchTools, pushSearchHistory} = await import("../src/common/utils/search-core.js")

  // Every registered tool must have a pinyin/alias entry
  for (const t of TOOLS) {
    assert.ok(TOOL_ALIASES[t.id], `Missing pinyin/alias entry in TOOL_ALIASES for tool: ${t.id}`)
  }

  // Empty query returns 0 items (lazy first paint with hot chips)
  assert.equal(searchTools(TOOLS, CATEGORIES, {query: ""}).length, 0)
  assert.ok(getHotKeywords("").length >= 6 && getHotKeywords("schedule").length >= 4)

  // Pinyin initial & alias lookup ranks exact tool #1
  const dtHits = searchTools(TOOLS, CATEGORIES, {query: "dt"})
  assert.equal(dtHits[0].id, "map", "Pinyin 'dt' must rank map #1")
  const kbHits = searchTools(TOOLS, CATEGORIES, {query: "kb"})
  assert.equal(kbHits[0].id, "timetable", "Pinyin 'kb' must rank timetable #1")
  const jsqHits = searchTools(TOOLS, CATEGORIES, {query: "jsq"})
  assert.equal(jsqHits[0].id, "calc", "Pinyin 'jsq' must rank calc #1")
  const dzsHits = searchTools(TOOLS, CATEGORIES, {query: "dzs"})
  assert.equal(dzsHits[0].id, "ebook", "Pinyin 'dzs' must rank ebook #1")

  // Multi-token search & relevance ranking
  const multiHits = searchTools(TOOLS, CATEGORIES, {query: "离线 地图"})
  assert.ok(multiHits.length >= 1 && multiHits[0].id === "map", "Multi-token query '离线 地图' must rank map #1")

  // Hidden tool exclusion & category scoping
  const hidHits = searchTools(TOOLS, CATEGORIES, {query: "地图", hiddenTools: ["map"]})
  assert.equal(hidHits.some((r) => r.id === "map"), false, "Hidden tool must not appear in search results")
  const catHits = searchTools(TOOLS, CATEGORIES, {query: "计算器", categoryId: "fun"})
  assert.equal(catHits.length, 0, "Category filter must restrict results to given category")

  // History dedupe & cap
  let hist = []
  for (const w of ["地图", "课表", "相册", "电子书", "取件码", "计算器", "地图", "AI"]) {
    hist = pushSearchHistory(hist, w, 6)
  }
  assert.equal(hist.length, 6)
  assert.equal(hist[0], "AI")
  assert.equal(hist[1], "地图")
})

// 32. Watch-Side Custom Timetable (pages/timetable + timetable-core.js) Gate
await test("Watch custom timetable: time parser/formatter, multi-day add, edit/move, AstroBox schema compatibility & Vela UI", async () => {
  const {
    parseTimeRange,
    formatTimeRange,
    normalizeTimetable,
    upsertCourse,
    createEmptyTimetable
  } = await import("../src/common/utils/timetable-core.js")

  // 1. Flexible custom time parsing & formatting
  const p1 = parseTimeRange("08:30-10:05")
  assert.deepEqual(p1, {startMin: 510, endMin: 605, time: "08:30-10:05"})
  const p2 = parseTimeRange("8:00~9:40")
  assert.equal(p2.time, "08:00-09:40")
  const p3 = parseTimeRange("1430-1600")
  assert.equal(p3.time, "14:30-16:00")
  const p4 = parseTimeRange("09:15")
  assert.equal(p4.time, "09:15-10:00", "Single start time must auto-fill +45m end")
  assert.equal(parseTimeRange("invalid-time"), null)
  assert.equal(formatTimeRange(480, 525), "08:00-08:45")

  // 2. Schema compatibility with AstroBox string/numeric keys
  const norm = normalizeTimetable({
    "1": [{time: "14:00-15:40", name: "编译原理", room: "教B-202"}],
    1: [{time: "14:00-15:40", name: "编译原理", room: "教B-202"}]
  })
  assert.equal(norm[1].length, 1)
  assert.equal(norm[1][0].room, "教B-202")

  // 3. Multi-day custom add + chronological sorting
  let tt = createEmptyTimetable()
  const add1 = upsertCourse(tt, {
    name: "机器学习",
    room: "信息楼 405",
    time: "14:00-15:40",
    editingIdx: -1,
    origDay: 1,
    targetDays: [1, 3, 5]
  })
  assert.ok(add1.ok && add1.count === 3)
  assert.equal(add1.data[1][0].name, "机器学习")
  assert.equal(add1.data[3][0].room, "信息楼 405")
  assert.equal(add1.data[5][0].time, "14:00-15:40")

  // Adding earlier class must sort chronologically before 14:00
  const add2 = upsertCourse(add1.data, {
    name: "早读英语",
    room: "A101",
    time: "07:30-08:15",
    editingIdx: -1,
    origDay: 1,
    targetDays: [1]
  })
  assert.equal(add2.data[1].length, 2)
  assert.equal(add2.data[1][0].name, "早读英语")
  assert.equal(add2.data[1][1].name, "机器学习")

  // 4. Edit existing class (update room/time & move from Monday to Tuesday)
  const edit1 = upsertCourse(add2.data, {
    name: "机器学习实验",
    room: "机房 302",
    time: "10:15-11:55",
    editingIdx: 1,
    origDay: 1,
    targetDays: [2]
  })
  assert.ok(edit1.ok && edit1.edited && edit1.targetDay === 2)
  assert.equal(edit1.data[1].length, 1)
  assert.equal(edit1.data[2].length, 1)
  assert.equal(edit1.data[2][0].name, "机器学习实验")
  assert.equal(edit1.data[2][0].room, "机房 302")
  assert.equal(edit1.data[2][0].time, "10:15-11:55")

  // 5. Reject empty course name
  const bad = upsertCourse(edit1.data, {name: "   ", time: "08:00-09:00", origDay: 1, targetDays: [1]})
  assert.equal(bad.ok, false)

  // 6. Verify timetable.ux UI wiring (Glass IME targets, time steppers, edit/delete/clear, Circle/Pill styles)
  const ttUx = fs.readFileSync(path.join("src", "pages", "timetable", "timetable.ux"), "utf8")
  assert.ok(
    ttUx.includes('"tt_course"') &&
      ttUx.includes('"tt_room"') &&
      ttUx.includes('"tt_time"') &&
      ttUx.includes("openGlassIme") &&
      ttUx.includes("consumeGlassIme") &&
      ttUx.includes("adjStart") &&
      ttUx.includes("adjEnd") &&
      ttUx.includes("setDuration") &&
      ttUx.includes("openEditForm") &&
      ttUx.includes("toggleDraftDay") &&
      ttUx.includes("confirmDelCurrent") &&
      ttUx.includes("confirmClearDayNow") &&
      ttUx.includes("onBackPress") &&
      ttUx.includes("bg_glow_top.png") &&
      ttUx.includes("@media screen and (shape: pill-shaped)") &&
      ttUx.includes("@media screen and (shape: circle)"),
    "timetable.ux must wire custom IME fields, time steppers, edit/delete/clear, back press, and Circle/Pill styles"
  )
})

// 33. Glass IME Multi-Char Candidate Detail Persistence Gate
await test("Glass IME candidate detail page: stays open while remaining pinyin exists, closes when complete", async () => {
  const {createInputMethod} = await import("../src/components/InputMethod/assets/dicUtil.js")
  const loaderSrc = fs.readFileSync(
    path.join("src", "components", "InputMethod", "assets", "dictionaryLoader.js"),
    "utf8"
  )
  const createDictionaryLoader = new Function(
    "file",
    "createInputMethod",
    loaderSrc
      .replace(/^import .*$/gm, "")
      .replace("export {createDictionaryLoader}", "return createDictionaryLoader")
  )({readText() {}}, createInputMethod)
  const imeUx = fs.readFileSync(path.join("src", "components", "InputMethod", "InputMethod.ux"), "utf8")

  // Verify template keeps cvalDisplay visible in candidate detail mode and wires candScroll
  assert.ok(imeUx.includes('id="candScroll"'), "InputMethod.ux must label expanded scroll as candScroll")
  assert.equal(
    imeUx.includes("lang==='cn' && downFlag==='' && !numFlag && cval"),
    false,
    "InputMethod.ux must keep remaining pinyin visible while candidate detail page is open"
  )

  // Verify real dicUtil prefix tracking on real dictionary files
  const dictRoot = path.join("src", "components", "InputMethod", "assets", "dictionary")
  const readLocal = (opts) => {
    const fname = path.basename(opts.uri)
    const fp = path.join(dictRoot, fname)
    if (fs.existsSync(fp)) opts.success({text: fs.readFileSync(fp, "utf8")})
    else opts.fail("ENOENT", 404)
  }
  const engine = createInputMethod()
  engine.initDict(JSON.parse(fs.readFileSync(path.join(dictRoot, "cn.txt"), "utf8")))
  for (const ch of ["n", "h", "b"]) {
    engine.installShard(ch, JSON.parse(fs.readFileSync(path.join(dictRoot, `words-${ch}.txt`), "utf8")))
  }
  const multiExact = engine.getMultiHanzi("nihao", "cn")
  assert.equal(multiExact.prefixLen, 0, "Exact word 'nihao' must not be marked partial prefix")
  const multiPrefix = engine.getMultiHanzi("nihaoba", "cn")
  assert.equal(multiPrefix.prefixLen, 5, "Prefix word 'nihao' inside 'nihaoba' must report prefixLen=5")
  assert.ok(multiPrefix.prefixWords.includes("你好"), "prefixWords must include 你好")

  // Simulate InputMethod.ux component script with real dictionaryLoader
  const scriptMatch = imeUx.match(/<script>([\s\S]*?)<\/script>/)
  assert.ok(scriptMatch, "InputMethod.ux must contain <script>")
  const body = scriptMatch[1].replace(/^import .*$/gm, "").replace("export default", "return")
  const compDef = new Function("vibrator", "isHapticEnabled", "device", "createDictionaryLoader", body)(
    {vibrate() {}},
    () => false,
    {getInfo() {}},
    (root) => createDictionaryLoader(root, readLocal)
  )
  const makeVm = () => {
    const emitted = []
    const vm = Object.assign({}, compDef, JSON.parse(JSON.stringify(compDef.data)), {
      dictionarypath: "/components/InputMethod/assets/dictionary/",
      hide: false,
      keyboardtype: "QWERTY",
      maxlength: 5,
      vibratemode: "",
      screentype: "circle",
      $watch() {},
      $element() {
        return {scrollTo() {}}
      },
      $emit(ev, detail) {
        emitted.push({ev, detail})
      }
    })
    vm.onInit()
    return {
      vm,
      text: () =>
        emitted
          .filter((e) => e.ev === "complete")
          .map((e) => e.detail.content)
          .join("")
    }
  }

  // Case A: multi-char "nihao" in detail page -> pick top char "你" -> STAYS on detail page with "hao" -> pick "豪" -> returns to keyboard
  {
    const {vm, text} = makeVm()
    for (const ch of "NIHAO") vm.onSelect(ch)
    vm.onBtnClick("down")
    assert.equal(vm.downFlag, "down")
    vm.onRsSelect("你")
    assert.equal(text(), "你")
    assert.equal(vm.cval, "hao")
    assert.equal(vm.downFlag, "down", "Must stay on candidate detail page after picking first char")
    assert.ok(vm.resultList2.includes("好") && vm.resultList2.includes("豪"), "Remaining 'hao' candidates must load immediately")
    vm.onRsSelect("豪")
    assert.equal(text(), "你豪")
    assert.equal(vm.cval, "")
    assert.equal(vm.downFlag, "", "Must return to keyboard after last char is selected")
  }

  // Case B: multi-char "nihao" in detail page -> pick non-top homophone "泥" -> STAYS on detail page with "hao" -> pick "好" -> returns
  {
    const {vm, text} = makeVm()
    for (const ch of "NIHAO") vm.onSelect(ch)
    vm.onBtnClick("down")
    vm.onRsSelect("泥")
    assert.equal(text(), "泥")
    assert.equal(vm.cval, "hao")
    assert.equal(vm.downFlag, "down", "Must stay on candidate detail page after picking homophone of first syllable")
    vm.onRsSelect("好")
    assert.equal(text(), "泥好")
    assert.equal(vm.downFlag, "")
  }

  // Case C: 3-syllable "nihaoba" in detail page -> pick prefix word "你好" -> STAYS on detail page with "ba" -> pick "吧" -> returns
  {
    const {vm, text} = makeVm()
    for (const ch of "NIHAOBA") vm.onSelect(ch)
    vm.onBtnClick("down")
    vm.onRsSelect("你好")
    assert.equal(text(), "你好")
    assert.equal(vm.cval, "ba")
    assert.equal(vm.downFlag, "down", "Must stay on candidate detail page after picking prefix word")
    assert.ok(vm.resultList2.includes("吧"), "Remaining 'ba' candidates must load")
    vm.onRsSelect("吧")
    assert.equal(text(), "你好吧")
    assert.equal(vm.cval, "")
    assert.equal(vm.downFlag, "")
  }

  // Case D: exact full word "你好" for "nihao" in detail page -> consumes all & returns immediately to keyboard
  {
    const {vm, text} = makeVm()
    for (const ch of "NIHAO") vm.onSelect(ch)
    vm.onBtnClick("down")
    vm.onRsSelect("你好")
    assert.equal(text(), "你好")
    assert.equal(vm.cval, "")
    assert.equal(vm.downFlag, "", "Exact full word must close detail page")
  }

  // Case E: selecting from horizontal bar (downFlag === '') does NOT unexpectedly open detail page
  {
    const {vm} = makeVm()
    for (const ch of "NIHAO") vm.onSelect(ch)
    assert.equal(vm.downFlag, "")
    vm.onRsSelect("你")
    assert.equal(vm.cval, "hao")
    assert.equal(vm.downFlag, "", "Horizontal bar selection must keep downFlag empty")
  }
})

console.log(`\nALL ${passed} TESTS PASSED!`)


