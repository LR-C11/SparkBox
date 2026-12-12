/**
 * SuperBox Companion — Official AstroBox V4 Plugin (API Level 4 / WASI Preview 3)
 * Reference: https://abox.run/docs/plugin-development/v4
 *
 * 100% Real Data & Real Network Integration:
 *  - Live Weather (Open-Meteo), Live Hot News (Toutiao), Live Stocks (EastMoney)
 *  - Notes, Chunked Lyrics/Docs, QR/Code128, TOTP, Timetable, Target Dates & Remote Control
 */

import {arch, platform} from "astrobox:psys-host-v4/os"
import {render, getRenderSize, Element} from "astrobox:psys-host-v4/ui"
import {getConnectedDeviceList} from "astrobox:psys-host-v4/device"
import {sendQaicMessage} from "astrobox:psys-host-v4/interconnect"
import {registerInterconnectRecv} from "astrobox:psys-host-v4/register"
import {
  WATCH_PKG_NAME,
  buildPingPacket,
  buildPushPacket,
  buildChunkPackets,
  parseTotpInput,
  parseWatchMessage
} from "./protocol.js"
import {fetchAllLiveFeeds, dispatchRemoteWebhook} from "./feeds.js"

const state = {
  hostInfo: "",
  devices: [],
  activeAddr: "",
  activeTab: "note", // note | lyrics | code | totp | feed | remote
  titleInput: "",
  bodyInput: "",
  cityInput: "北京",
  stocksInput: "01810.HK,000001.SH,399001.SZ",
  remoteWebhookUrl: "http://127.0.0.1:8765/remote",
  codeFmt: "qrcode",
  syncingFeed: false,
  statusLog: "等待连接小米手表/手环...",
  lastWatchInfo: "",
  lastRemoteCmd: "无",
  receivedNotes: [],
  uiElementId: ""
}

function refreshDevices() {
  try {
    const list = getConnectedDeviceList() || []
    state.devices = Array.isArray(list) ? list : []
    if (state.devices.length > 0 && !state.activeAddr) {
      state.activeAddr = state.devices[0].addr || ""
    }
    for (let i = 0; i < state.devices.length; i++) {
      const addr = state.devices[i].addr
      if (addr) {
        try {
          registerInterconnectRecv(addr, WATCH_PKG_NAME)
        } catch (e) {
          // already registered or device reconnecting
        }
      }
    }
  } catch (e) {
    state.statusLog = "读取已连接设备失败: " + String(e)
  }
}

function sendToActiveWatch(jsonStr) {
  if (!state.activeAddr) {
    refreshDevices()
  }
  if (!state.activeAddr) {
    state.statusLog = "未发现已连接设备，请先在 AstroBox 中连接手环/手表"
    rerender()
    return false
  }
  try {
    sendQaicMessage(state.activeAddr, WATCH_PKG_NAME, jsonStr)
    return true
  } catch (e) {
    state.statusLog = "发送失败: " + String(e)
    rerender()
    return false
  }
}

async function fetchAndPushLiveFeed() {
  if (state.syncingFeed) return
  state.syncingFeed = true
  state.statusLog = `正在实时拉取「${state.cityInput || "北京"}」天气、热榜新闻与实时行情...`
  rerender()
  try {
    const {feed, errors} = await fetchAllLiveFeeds({
      city: state.cityInput || "北京",
      tickers: state.stocksInput || "01810.HK,000001.SH,399001.SZ"
    })
    if (!feed.weather && feed.news.length === 0 && feed.stocks.length === 0) {
      state.statusLog = "拉取失败: " + errors.join(" | ")
    } else {
      const ok = sendToActiveWatch(buildPushPacket("feed", "实时资讯", feed))
      if (ok) {
        const summary = [
          feed.weather ? `${feed.weather.city} ${feed.weather.temp}° ${feed.weather.cond}` : "",
          feed.news.length ? `${feed.news.length}条新闻` : "",
          feed.stocks.length ? `${feed.stocks.length}只行情` : ""
        ]
          .filter(Boolean)
          .join(" / ")
        state.statusLog = errors.length
          ? `部分同步成功 (${summary})；异常: ${errors.join("; ")}`
          : `已同步实时数据: ${summary}`
      }
    }
  } catch (e) {
    state.statusLog = "联网拉取失败: " + String(e && e.message ? e.message : e)
  } finally {
    state.syncingFeed = false
    rerender()
  }
}

function rerender() {
  if (!state.uiElementId) return
  renderUiTree(state.uiElementId)
}

function buildTabBtn(id, label) {
  const active = state.activeTab === id
  return new Element("button", label)
    .padding(8)
    .radius(8)
    .bg(active ? "#0D6EFF" : "#262626")
    .textColor("#FFFFFF")
    .on("click", "tab:" + id)
}

function renderUiTree(elementId) {
  const size = getRenderSize()
  const root = new Element("div", null).flex().padding(14).bg("#0B0B0D")

  const header = new Element("div", null).padding(12).radius(14).bg("#1A1A1E")
  header.child(new Element("p", "SuperBox Companion · AstroBox V4").textColor("#FFFFFF"))
  header.child(
    new Element(
      "p",
      `运行环境: ${state.hostInfo} | 画布 ${size ? size.width : 0}px | 目标包名: ${WATCH_PKG_NAME}`
    ).textColor("#9CA3AF")
  )
  root.child(header)

  const devRow = new Element("div", null).flex().padding(8)
  const devLabel =
    state.devices.length > 0
      ? `已连接 ${state.devices.length} 台设备 (${state.activeAddr})`
      : "暂无已连接设备"
  devRow.child(new Element("p", devLabel).textColor("#19CE79"))
  devRow.child(
    new Element("button", "刷新设备")
      .padding(8)
      .radius(8)
      .bg("#262626")
      .textColor("#FFFFFF")
      .on("click", "action:refresh")
  )
  devRow.child(
    new Element("button", "握手 Ping")
      .padding(8)
      .radius(8)
      .bg("#0D6EFF")
      .textColor("#FFFFFF")
      .on("click", "action:ping")
  )
  root.child(devRow)

  const tabBar = new Element("div", null).flex().padding(6)
  tabBar.child(buildTabBtn("note", "便签"))
  tabBar.child(buildTabBtn("lyrics", "歌词/长文"))
  tabBar.child(buildTabBtn("code", "生码"))
  tabBar.child(buildTabBtn("totp", "TOTP"))
  tabBar.child(buildTabBtn("feed", "实时资讯"))
  tabBar.child(buildTabBtn("remote", "遥控日志"))
  root.child(tabBar)

  const panel = new Element("div", null).padding(12).radius(14).bg("#1A1A1E")
  if (state.activeTab === "note" || state.activeTab === "lyrics" || state.activeTab === "code" || state.activeTab === "totp") {
    panel.child(
      new Element("input", state.titleInput)
        .prop("placeholder", 
          state.activeTab === "totp"
            ? "账号名称 (如 GitHub)"
            : state.activeTab === "code"
              ? "生码标题 (如 会员卡)"
              : "标题"
        )
        .on("change", "input:title")
    )
    panel.child(
      new Element("input", state.bodyInput)
        .prop("placeholder", 
          state.activeTab === "totp"
            ? "输入 Base32 密钥或 otpauth:// URI"
            : state.activeTab === "code"
              ? "输入二维码文本或 Code128 条码内容"
              : "输入正文内容（长文本将自动分片传输）"
        )
        .on("change", "input:body")
    )
    if (state.activeTab === "code") {
      panel.child(
        new Element("button", `当前码制: ${state.codeFmt === "barcode" ? "Code128 条形码" : "QR 二维码"} (点击切换)`)
          .padding(8)
          .radius(8)
          .bg("#262626")
          .textColor("#FFFFFF")
          .on("click", "action:toggle_code_fmt")
      )
    }
    panel.child(
      new Element("button", "一键推送到手表/手环")
        .padding(10)
        .radius(10)
        .bg("#0D6EFF")
        .textColor("#FFFFFF")
        .on("click", "action:push")
    )
  } else if (state.activeTab === "feed") {
    panel.child(new Element("p", "实时联网拉取 Open-Meteo 天气、实时新闻热榜与东方财富实时股价并推送至手环。").textColor("#D1D5DB"))
    panel.child(
      new Element("input", state.cityInput)
        .prop("placeholder", "天气城市（如 北京 / 上海 / 深圳 / Tokyo）")
        .on("change", "input:city")
    )
    panel.child(
      new Element("input", state.stocksInput)
        .prop("placeholder", "自选代码，逗号分隔（如 01810.HK,000001.SH,399001.SZ,AAPL）")
        .on("change", "input:stocks")
    )
    panel.child(
      new Element("button", state.syncingFeed ? "正在拉取实时数据..." : "立即拉取并同步到手表")
        .padding(10)
        .radius(10)
        .bg("#19CE79")
        .textColor("#000000")
        .on("click", "action:push_feed")
    )
  } else {
    panel.child(new Element("p", "遥控指令将真实 POST 到下方 Webhook 或本机 pc-bridge.mjs 桥接服务：").textColor("#D1D5DB"))
    panel.child(
      new Element("input", state.remoteWebhookUrl)
        .prop("placeholder", "Webhook / 本机桥接地址（如 http://127.0.0.1:8765/remote）")
        .on("change", "input:webhook")
    )
    panel.child(new Element("p", `最近执行记录：${state.lastRemoteCmd}`).textColor("#FFFFFF"))
    panel.child(new Element("p", `手环回传便签数：${state.receivedNotes.length}`).textColor("#9CA3AF"))
  }
  root.child(panel)

  const footer = new Element("div", null).padding(10).radius(12).bg("#141418")
  footer.child(new Element("p", "状态: " + state.statusLog).textColor("#60A5FA"))
  if (state.lastWatchInfo) {
    footer.child(new Element("p", "设备握手: " + state.lastWatchInfo).textColor("#19CE79"))
  }
  root.child(footer)

  render(elementId, root)
}

export const lifecycle = {
  async onLoad() {
    state.hostInfo = `${platform()}/${arch()}`
    refreshDevices()
    state.statusLog = "SuperBox V4 插件已加载，准备就绪"
  }
}

export const event = {
  async onEvent(eventType, payload) {
    if (eventType === "interconnect-message") {
      const msg = parseWatchMessage(payload)
      if (!msg) return ""
      if (msg.op === "pong" || msg.op === "hello") {
        state.lastWatchInfo = `${msg.model || "Vela"} (${msg.shape || "watch"} ${msg.width || ""}x${msg.height || ""})`
        state.statusLog = "手表握手成功"
      } else if (msg.op === "ack") {
        state.statusLog = msg.ok ? "手表已确认接收并保存" : "手表返回接收失败"
      } else if (msg.op === "remote") {
        const res = await dispatchRemoteWebhook(state.remoteWebhookUrl, msg.cmd)
        state.lastRemoteCmd = `${msg.cmd || "unknown"} -> ${res.detail} @ ${new Date().toLocaleTimeString()}`
        state.statusLog = res.detail
        sendToActiveWatch(JSON.stringify({v: 1, op: "remote_ack", cmd: msg.cmd || "", ok: res.ok, detail: res.detail}))
      } else if (msg.op === "pull" && msg.kind === "feed") {
        await fetchAndPushLiveFeed()
        return ""
      } else if (msg.op === "export_note" && msg.data) {
        state.receivedNotes.unshift(msg.data)
        state.statusLog = `收到手环便签「${msg.data.title || "未命名"}」`
      }
      rerender()
    }
    return ""
  },

  async onUiEvent(eventId, uiEvent, payload) {
    if (eventId.indexOf("tab:") === 0) {
      state.activeTab = eventId.slice(4)
      rerender()
      return ""
    }
    if (eventId === "input:title") {
      state.titleInput = String(payload || "")
      return ""
    }
    if (eventId === "input:body") {
      state.bodyInput = String(payload || "")
      return ""
    }
    if (eventId === "input:city") {
      state.cityInput = String(payload || "").trim() || "北京"
      return ""
    }
    if (eventId === "input:stocks") {
      state.stocksInput = String(payload || "").trim()
      return ""
    }
    if (eventId === "input:webhook") {
      state.remoteWebhookUrl = String(payload || "").trim()
      return ""
    }
    if (eventId === "action:refresh") {
      refreshDevices()
      state.statusLog = `已刷新，发现 ${state.devices.length} 台连接设备`
      rerender()
      return ""
    }
    if (eventId === "action:ping") {
      if (sendToActiveWatch(buildPingPacket())) {
        state.statusLog = "已发送 Ping 握手包..."
        rerender()
      }
      return ""
    }
    if (eventId === "action:toggle_code_fmt") {
      state.codeFmt = state.codeFmt === "barcode" ? "qrcode" : "barcode"
      rerender()
      return ""
    }
    if (eventId === "action:push_feed") {
      await fetchAndPushLiveFeed()
      return ""
    }
    if (eventId === "action:push") {
      const title = state.titleInput.trim() || "手机推送"
      const body = state.bodyInput.trim()
      if (!body) {
        state.statusLog = "请先填写要推送的内容"
        rerender()
        return ""
      }
      if (state.activeTab === "totp") {
        const parsed = parseTotpInput(body, title)
        if (!parsed) {
          state.statusLog = "无效的 Base32 密钥或 otpauth:// 链接"
          rerender()
          return ""
        }
        if (sendToActiveWatch(buildPushPacket("totp", parsed.issuer, parsed))) {
          state.statusLog = `已推送动态口令「${parsed.issuer}」`
        }
      } else if (state.activeTab === "code") {
        if (sendToActiveWatch(buildPushPacket("code", title, {label: title, value: body, format: state.codeFmt}))) {
          state.statusLog = `已推送${state.codeFmt === "barcode" ? "条形码" : "二维码"}「${title}」`
        }
      } else if (state.activeTab === "lyrics" || body.length > 900) {
        const chunks = buildChunkPackets(state.activeTab === "lyrics" ? "lyrics" : "note", title, body)
        let ok = true
        for (let i = 0; i < chunks.length; i++) {
          if (!sendToActiveWatch(chunks[i])) {
            ok = false
            break
          }
        }
        if (ok) state.statusLog = `已分片推送「${title}」(${chunks.length}片)`
      } else {
        if (sendToActiveWatch(buildPushPacket("note", title, {content: body}))) {
          state.statusLog = `已推送便签「${title}」`
        }
      }
      rerender()
    }
    return ""
  },

  async onUiRender(elementId) {
    state.uiElementId = elementId
    refreshDevices()
    renderUiTree(elementId)
  },

  async onCardRender() {}
}
