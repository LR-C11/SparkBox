#!/usr/bin/env node
/**
 * SparkBox Zero-Dependency Local & LAN Remote Bridge (default 0.0.0.0:8765)
 * Receives HTTP POST { cmd } forwarded from the AstroBox SparkBox plugin
 * and executes genuine OS-level keystrokes (PPT/Slide Left/Right, Media Play/Pause,
 * System Volume Up/Down, Screenshot/Shutter) on Windows, macOS, and Linux.
 *
 * Usage:
 *   node astrobox-plugin/pc-bridge.mjs
 *   SUPERBOX_BRIDGE_HOST=127.0.0.1 SUPERBOX_BRIDGE_PORT=8765 node astrobox-plugin/pc-bridge.mjs
 */

import http from "node:http"
import os from "node:os"
import {execFile, spawn} from "node:child_process"

const PORT = Number(process.env.SUPERBOX_BRIDGE_PORT) || 8765
const HOST = process.env.SUPERBOX_BRIDGE_HOST || "0.0.0.0"

// Win32 virtual key codes (all 6 are extended keys -> KEYEVENTF_EXTENDEDKEY = 0x0001)
const WIN_VK = {
  prev: 0x25,       // VK_LEFT
  next: 0x27,       // VK_RIGHT
  play_pause: 0xb3, // VK_MEDIA_PLAY_PAUSE
  vol_down: 0xae,   // VK_VOLUME_DOWN
  vol_up: 0xaf,     // VK_VOLUME_UP
  shutter: 0x2c     // VK_SNAPSHOT (PrintScreen)
}

const LINUX_XDO = {
  prev: "Left",
  next: "Right",
  play_pause: "XF86AudioPlay",
  vol_down: "XF86AudioLowerVolume",
  vol_up: "XF86AudioRaiseVolume",
  shutter: "Print"
}

// Persistent Windows PowerShell worker: compiles keybd_event ONCE at startup (~5ms per keypress!)
let winWorker = null
let winReady = false
let winQueue = []
let winBuf = ""

function getWinWorker() {
  if (winWorker && !winWorker.killed) return winWorker
  winReady = false
  winBuf = ""
  const initScript = [
    'Add-Type -TypeDefinition \'using System; using System.Runtime.InteropServices; public class SBKey { [DllImport("user32.dll")] public static extern void keybd_event(byte v, byte s, uint f, UIntPtr e); }\';',
    '[Console]::Out.WriteLine("READY"); [Console]::Out.Flush();',
    'while (($line = [Console]::In.ReadLine()) -ne $null) {',
    '  $v = 0;',
    '  if ([int]::TryParse($line.Trim(), [ref]$v) -and $v -gt 0 -and $v -le 255) {',
    '    [SBKey]::keybd_event([byte]$v, 0, 1, [UIntPtr]::Zero);',
    '    [SBKey]::keybd_event([byte]$v, 0, 3, [UIntPtr]::Zero);',
    '    [Console]::Out.WriteLine("OK:" + $v);',
    '  } else {',
    '    [Console]::Out.WriteLine("ERR:bad_vk");',
    '  }',
    '  [Console]::Out.Flush();',
    '}'
  ].join(" ")
  winWorker = spawn("powershell.exe", ["-NoProfile", "-NoLogo", "-NonInteractive", "-Command", initScript], {
    stdio: ["pipe", "pipe", "pipe"]
  })
  winWorker.stdout.on("data", (chunk) => {
    winBuf += chunk.toString("utf8")
    let nl
    while ((nl = winBuf.indexOf("\n")) >= 0) {
      const line = winBuf.slice(0, nl).trim()
      winBuf = winBuf.slice(nl + 1)
      if (line === "READY") {
        winReady = true
        flushWinQueue()
      } else if (winQueue.length > 0 && winQueue[0].sent) {
        const cur = winQueue.shift()
        clearTimeout(cur.timer)
        if (line.startsWith("OK:")) cur.resolve()
        else cur.reject(new Error(line || "win32 key error"))
        flushWinQueue()
      }
    }
  })
  winWorker.on("exit", () => {
    winWorker = null
    winReady = false
    while (winQueue.length > 0) {
      const item = winQueue.shift()
      clearTimeout(item.timer)
      item.reject(new Error("PowerShell key worker exited"))
    }
  })
  return winWorker
}

function flushWinQueue() {
  if (!winReady || !winWorker || winQueue.length === 0 || winQueue[0].sent) return
  const item = winQueue[0]
  item.sent = true
  try {
    winWorker.stdin.write(String(item.vk) + "\n")
  } catch (e) {
    winQueue.shift()
    clearTimeout(item.timer)
    item.reject(e)
    flushWinQueue()
  }
}

function sendWinKey(vk) {
  return new Promise((resolve, reject) => {
    getWinWorker()
    const entry = {
      vk,
      sent: false,
      resolve,
      reject,
      timer: setTimeout(() => {
        const idx = winQueue.indexOf(entry)
        if (idx >= 0) winQueue.splice(idx, 1)
        reject(new Error("Windows key execution timeout"))
      }, 5000)
    }
    winQueue.push(entry)
    flushWinQueue()
  })
}

function executeOsCommand(cmd) {
  const plat = process.platform
  if (plat === "win32") {
    const vk = WIN_VK[cmd]
    if (!vk) return Promise.reject(new Error("Unsupported command: " + cmd))
    return sendWinKey(vk)
  }
  return new Promise((resolve, reject) => {
    if (plat === "darwin") {
      const scripts = {
        prev: 'tell application "System Events" to key code 123',
        next: 'tell application "System Events" to key code 124',
        play_pause: 'tell application "System Events" to key code 49',
        vol_down:
          "set v to output volume of (get volume settings)\nif v is missing value then error \"No software volume control\"\nset volume output volume (v - 8)",
        vol_up:
          "set v to output volume of (get volume settings)\nif v is missing value then error \"No software volume control\"\nset volume output volume (v + 8)",
        shutter: 'tell application "System Events" to keystroke "3" using {command down, shift down}'
      }
      const sc = scripts[cmd]
      if (!sc) return reject(new Error("Unsupported command: " + cmd))
      execFile("osascript", ["-e", sc], {timeout: 5000}, (err) => {
        if (err) reject(err)
        else resolve()
      })
      return
    }
    const key = LINUX_XDO[cmd]
    if (!key) return reject(new Error("Unsupported command: " + cmd))
    execFile("xdotool", ["key", key], {timeout: 5000}, (err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

function sendJson(res, status, payload) {
  if (res.writableEnded || res.destroyed) return
  try {
    res.writeHead(status, {"Content-Type": "application/json"})
    res.end(JSON.stringify(payload))
  } catch (e) {}
}

function listLanUrls() {
  const urls = [`http://127.0.0.1:${PORT}/remote`]
  if (HOST !== "0.0.0.0" && HOST !== "::") return [`http://${HOST}:${PORT}/remote`]
  const nets = os.networkInterfaces()
  for (const name of Object.keys(nets)) {
    for (const info of nets[name] || []) {
      if (info && info.family === "IPv4" && !info.internal) {
        urls.push(`http://${info.address}:${PORT}/remote`)
      }
    }
  }
  return urls
}

const server = http.createServer((req, res) => {
  let pathname = ""
  try {
    pathname = new URL(req.url || "/", "http://localhost").pathname.replace(/\/+$/, "")
  } catch (e) {
    return sendJson(res, 400, {ok: false, error: "Invalid URL"})
  }
  if (req.method === "GET" && (pathname === "" || pathname === "/ping")) {
    return sendJson(res, 200, {ok: true, service: "sparkbox-bridge"})
  }
  if (req.method !== "POST" || pathname !== "/remote") {
    return sendJson(res, 404, {ok: false, error: "POST /remote expected"})
  }
  const chunks = []
  let totalLen = 0
  let tooLarge = false
  req.on("data", (c) => {
    totalLen += c.length
    if (totalLen > 4096) {
      tooLarge = true
      sendJson(res, 413, {ok: false, error: "Payload too large"})
      req.destroy()
      return
    }
    chunks.push(c)
  })
  req.on("end", () => {
    if (tooLarge || res.writableEnded || res.destroyed) return
    let msg
    try {
      const body = Buffer.concat(chunks).toString("utf8")
      msg = JSON.parse(body || "{}")
    } catch (e) {
      return sendJson(res, 400, {ok: false, error: "Invalid JSON"})
    }
    const cmd = String(msg && msg.cmd ? msg.cmd : "")
    if (!Object.prototype.hasOwnProperty.call(WIN_VK, cmd)) {
      return sendJson(res, 400, {ok: false, error: "Invalid cmd"})
    }
    executeOsCommand(cmd)
      .then(() => {
        console.log(`[SparkBox Bridge] Executed OS key: ${cmd}`)
        sendJson(res, 200, {ok: true, cmd})
      })
      .catch((e) => {
        sendJson(res, 500, {ok: false, error: String(e && e.message ? e.message : e)})
      })
  })
})

if (process.platform === "win32") {
  getWinWorker()
}

server.listen(PORT, HOST, () => {
  console.log(`SparkBox Remote Bridge listening (${process.platform}):`)
  for (const u of listLanUrls()) console.log(`  - ${u}`)
})
