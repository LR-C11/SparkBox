#!/usr/bin/env node
/**
 * SuperBox Zero-Dependency Local Remote Bridge (127.0.0.1:8765)
 * Receives real HTTP POST { cmd } forwarded from the AstroBox V4 SuperBox plugin
 * and executes genuine OS-level keystrokes (PPT/Slide Left/Right, Media Play/Pause,
 * System Volume Up/Down, Screenshot/Shutter) on Windows, macOS, and Linux.
 *
 * Usage: node astrobox-plugin/pc-bridge.mjs
 */

import http from "node:http"
import {execFile} from "node:child_process"

const PORT = Number(process.env.SUPERBOX_BRIDGE_PORT) || 8765
const HOST = "127.0.0.1"

// Win32 virtual key codes for SendInput / keybd_event via PowerShell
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

function executeOsCommand(cmd) {
  return new Promise((resolve, reject) => {
    const plat = process.platform
    if (plat === "win32") {
      const vk = WIN_VK[cmd]
      if (!vk) return reject(new Error("Unsupported command: " + cmd))
      const ps = `Add-Type -TypeDefinition 'using System; using System.Runtime.InteropServices; public class K { [DllImport("user32.dll")] public static extern void keybd_event(byte v, byte s, uint f, UIntPtr e); }'; [K]::keybd_event(${vk},0,0,[UIntPtr]::Zero); [K]::keybd_event(${vk},0,2,[UIntPtr]::Zero)`
      execFile("powershell.exe", ["-NoProfile", "-Command", ps], (err) => {
        if (err) reject(err)
        else resolve()
      })
      return
    }
    if (plat === "darwin") {
      const scripts = {
        prev: 'tell application "System Events" to key code 123',
        next: 'tell application "System Events" to key code 124',
        play_pause: 'tell application "System Events" to key code 49',
        vol_down: "set volume output volume ((output volume of (get volume settings)) - 8)",
        vol_up: "set volume output volume ((output volume of (get volume settings)) + 8)",
        shutter: 'tell application "System Events" to keystroke "3" using {command down, shift down}'
      }
      const sc = scripts[cmd]
      if (!sc) return reject(new Error("Unsupported command: " + cmd))
      execFile("osascript", ["-e", sc], (err) => {
        if (err) reject(err)
        else resolve()
      })
      return
    }
    const key = LINUX_XDO[cmd]
    if (!key) return reject(new Error("Unsupported command: " + cmd))
    execFile("xdotool", ["key", key], (err) => {
      if (err) reject(err)
      else resolve()
    })
  })
}

const server = http.createServer((req, res) => {
  if (req.method !== "POST" || req.url !== "/remote") {
    res.writeHead(404, {"Content-Type": "application/json"})
    res.end(JSON.stringify({ok: false, error: "POST /remote expected"}))
    return
  }
  let body = ""
  req.on("data", (c) => {
    body += c
    if (body.length > 4096) req.destroy()
  })
  req.on("end", async () => {
    try {
      const msg = JSON.parse(body || "{}")
      const cmd = String(msg.cmd || "")
      if (!Object.prototype.hasOwnProperty.call(WIN_VK, cmd)) {
        res.writeHead(400, {"Content-Type": "application/json"})
        res.end(JSON.stringify({ok: false, error: "Invalid cmd"}))
        return
      }
      await executeOsCommand(cmd)
      console.log(`[SuperBox Bridge] Executed OS key: ${cmd}`)
      res.writeHead(200, {"Content-Type": "application/json"})
      res.end(JSON.stringify({ok: true, cmd}))
    } catch (e) {
      res.writeHead(500, {"Content-Type": "application/json"})
      res.end(JSON.stringify({ok: false, error: String(e && e.message ? e.message : e)}))
    }
  })
})

server.listen(PORT, HOST, () => {
  console.log(`SuperBox Remote Bridge listening on http://${HOST}:${PORT}/remote (${process.platform})`)
})
